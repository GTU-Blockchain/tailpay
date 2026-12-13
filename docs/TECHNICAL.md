# Teknik Dokümantasyon

tailpay'in nasıl çalıştığının kısa özeti. `[Açık]` işaretli konular henüz karar verilmemiş ya da test edilmemiştir.

Uygulamanın adı **tailpay** (11 Aralık 2026 kararı; ilk adı Tap & Swap Pay). Ad, kullanıcının gördüğü her yerde tailpay'dir: uygulama adı, cüzdanda görünen MWA kimliği, Para iste QR'ının etiketi, dokümanlar. Android paket kimliği `com.gtublockchain.tailpay`, URL şeması `tailpay`, release keystore/alias adları `tailpay-release.keystore` / `tailpay` olarak ayarlandı (GitHub repo adı `tap-swap-pay` kalır). İlk Solana dApp Store yayınından sonra paket kimliği ve release keystore asla değiştirilmemelidir; değiştirmek kurulu sürümün güncellenmesini bozar.

## Mimari

```
Android uygulaması ──MWA──> Cüzdan (Phantom / Fake Wallet / Seed Vault)
        │
        └──> Proxy (API key'leri burada) ──> CoinGecko API
                                         ├─> Jupiter Swap V2 /build
                                         └─> Solana RPC
```

| Bileşen                  | Görevi                                                 | Teknoloji                                                                                |
| ------------------------ | ------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| Android uygulaması       | Ekranlar, değerlendirme motoru, işlemi kurma           | `npx solana-mobile@latest create` şablonu; React Native ya da Kotlin `[Açık]`            |
| Cüzdan                   | İşlemi imzalamak                                       | MWA                                                                                      |
| Proxy                    | Key saklama, istekleri iletme, önbellek, hız sınırı    | Node + TypeScript (Hono), yerelde Node, canlıda Vercel (Fluid Compute, `docs/DEPLOY.md`) |
| CoinGecko                | Fiyat, havuz verisi, likidite, hacim, trend, fiat kuru | REST API, network ID `solana`                                                            |
| Jupiter Swap V2 `/build` | Ham swap talimatları                                   | ExactIn                                                                                  |
| Solana RPC               | Bakiyeler, işlem gönderme, `findReference`             | Helius ya da QuickNode                                                                   |

Uygulama hiçbir API key taşımaz ve özel anahtar görmez. İmza yalnızca cüzdanda atılır.

## Ekranlar

- **Öde:** QR okut / adres yapıştır → token'ları sırala → öneri → tek onay → "Ödendi" + üstü.
- **Para iste:** Tutar (USD/EUR/TRY) → CoinGecko kuruyla USDC → `reference`'lı Solana Pay QR → `findReference` ile "Ödendi".

Arayüz `app/src/tailpay` altındaki tailpay tasarımıdır. Uygulama tailpay ile açılır ve tek ekran akışı budur; ilk sürümün iskelet ekranları kaldırıldı. Ekranlar uygulamanın kendi cüzdan, motor ve ödeme kodunu çağırır; tailpay'in örnek verisi yalnızca `EXPO_PUBLIC_USE_MOCKS=true` iken görünür. tailpay'deki "Practice mode" uygulamanın `SIMULATE_ONLY` ayarının kendisidir.

tailpay'de ödeme şöyle ilerler: QR okunur ya da bağlantı yapıştırılır (uygulamanın Solana Pay ayrıştırıcısı; yalnızca USDC istekleri) → cüzdan taze okunur, en fazla 5 token Jupiter'den fiyatlanır ve motor sıralar → seçim ekranında en ucuz gerçek teklif önerilir, seçili token'ın gerekçeleri görünür → onay ekranında alıcı (dokununca tam adres) ve tutar QR'daki değerlerle gösterilir; tutarsız QR'da varsayılan tutar notu çıkar, canlı modda `EXPO_PUBLIC_MAX_LIVE_USDC` sınırı aşılırsa ödeme açılmaz → gönderim ekranı `executeConfirmPayment` akışını çalıştırır (teklif tazeleme, cüzdan, onay aşamaları). Practice mode'da da cüzdan imzalar, işlem yalnızca simüle edilir. İki işlemli yedek yalnızca `TwoTxFallbackRequiredError` gelince, atomik olmadığı uyarısı ve ikinci bir onayla açılır. Canlı modda doğrudan USDC ödemesi henüz yok; USDC kartı gösterilmez.

Para iste'de kur proxy üzerinden CoinGecko'dan gelir; kur yoksa yedek değer kullanılmaz, "Rate unavailable" ekranı açılır. QR, tutar ekranında gösterilen USDC'yi (2 ondalık) bağlı cüzdana ister ve her kod için yeni bir `reference` taşır. Kod ekranı açıkken `src/solanaPay/findReference.ts` ~3 sn'de bir `getSignaturesForAddress(reference)` çağırır; bulunan işlem `getTransaction` ile doğrulanır (işlem başarılı, USDC mint'i doğru, alıcının USDC bakiyesi en az istenen tutar kadar artmış). Eksik ödeme ekranda belirtilir ve beklemeye devam edilir. Gelen ödeme imzasıyla etkinlik listesine eklenir.

Etkinlik listesi telefonda, cüzdan adresine göre saklanır (AsyncStorage, `tailpay.activity.<adres>`, son 50 kayıt). Practice ödemeleri kaydedilmez. Kayıtta işlem imzası tutulur, makbuz Solscan'e bağlanır.

## Ödeme akışı

Ödeme tek ve atomik bir işlemdir: swap ve alıcıya tam tutarda USDC transferi aynı işlemde, tek imzayla gider. Swap yeterli USDC üretmezse bütün işlem geri alınır.

1. **İsteği çöz:** QR'daki `solana:` URL'sinden alıcı, tutar, token ve `reference` okunur.
2. **Giriş miktarı:** CoinGecko fiyatıyla gereken token miktarı hesaplanır, %2 fazla pay eklenir.
3. **Teklif:** Proxy üzerinden `GET /swap/v2/build` (`taker`, `slippageBps`, `maxAccounts=64`).
4. **Eşik kontrolü:** `otherAmountThreshold` ödeme tutarının altındaysa fazla pay %1 artırılıp yeniden istenir.
5. **İşlemi kur:** Talimatlar aşağıdaki sırayla birleştirilip v0 işlem derlenir.
6. **Boyut kontrolü:** 1232 baytı aşarsa `maxAccounts` 64 → 40 → 30 → 20 düşürülür.
7. **İmza:** İmza öncesinde derlenen işlem çözülüp alıcı ATA, USDC mint, tam tutar, `reference`, ücret ödeyici ve tek imzacı doğrulanır; imzasız ön simülasyon (`sigVerify: false`) geçtikten sonra tek MWA `signTransactions` çağrısıyla imzalanır. Onayda beklenirse ya da boyut merdiveni uzarsa teklif tazelenir. Dönen mesaj baytları ve Ed25519 imzası doğrulanır.
8. **Gönder ve doğrula:** İmzalı işlem önce `sigVerify: true` ile simüle edilir (`SIMULATE_ONLY=true` iken yalnızca burada durulur). Canlı modda `sendTransaction` ile gönderilip dönen imza doğrulanır; `getSignatureStatuses` her ~2 sn yoklanarak aynı imzalı baytlar yeniden iletilir. `getBlockHeight` ile blockhash süresi (son bir durum kontrolüyle) ve 90 sn genel zaman aşımı izlenir; durum kesinleşmezse yeni işlem açılmadan `"durum bilinmiyor"` ve Solscan bağlantısı gösterilir. Onayda `getTransaction` öncesi/sonrası bakiyelerinden gerçek artan USDC ("üstü") ve harcanan token hesaplanır (alınamazsa "tahmini" olarak gösterilir).

### Talimat sırası

| Sıra | Talimat                                                  | Kaynak   |
| ---- | -------------------------------------------------------- | -------- |
| 1    | Compute unit limit                                       | Jupiter  |
| 2    | Compute unit fiyatı                                      | Jupiter  |
| 3    | Setup                                                    | Jupiter  |
| 4    | Swap                                                     | Jupiter  |
| 5    | Alıcının USDC hesabını oluştur (idempotent)              | Uygulama |
| 6    | Alıcıya tam tutarda USDC `transferChecked` + `reference` | Uygulama |
| 7    | Cleanup                                                  | Jupiter  |
| 8    | `otherInstructions`, `tipInstruction` (varsa)            | Jupiter  |

Bu akış erken simülasyonlarda WIF, BONK ve POPCAT ile (681–1013 bayt, alıcıya tam 3,00 USDC), ardından mainnet'te BONK → USDC ile doğrulandı. Gerçek mainnet kullanımı alıcı ATA'sı mevcutken ~240k CU, yeni ATA oluşturulurken ~300k CU düzeyindedir. Jupiter Swap V2 `/build` yanıtı yalnızca compute unit fiyatını (`SetComputeUnitPrice`) döndürdüğü için uygulama 1. sıraya 400.000 CU limitini ekler (Jupiter limit döndürürse kopyalanmadan korunur); 400.000 CU sınırında hâlâ pay olsa da daha karmaşık rotalarda izlenmesi gereken bir sınırdır.

### Yedekler ve sınırlar

- **İki işlemli yedek:** Yalnızca atomik işlem `maxAccounts=20` adımında da 1232 bayt / hesap sınırına sığmadığında (`TransactionTooLargeError`) ve kullanıcı atomik olmama uyarısını ikinci bir açık onayla kabul ettiğinde devreye girer. A işlemi (swap → ödeyicinin USDC hesabı) ve B işlemi (alıcı ATA + `transferChecked` + `reference`) tek `signTransactions([A, B])` penceresinde imzalanır. Canlı modda önce A gönderilip onaylanır; yalnızca A onaylanırsa `getTokenAccountsByOwner` ile USDC bakiyesi ve B'nin blockhash süresi kontrol edilip B simüle edilerek gönderilir. B süresi dolarsa otomatik yeni B kurulmaz/imzalanmaz; B gerçekleşmezse USDC ödeyicide kalır ve alıcı ödenmez. Simülasyon modunda B, A'nın yayınlanmamış çıktısını göremediği için yetersiz bakiye simülasyonu açıkça not edilir.
- **USDC ile ödeme** (`app/src/payment/usdcFlow.ts`), ikisi de tek ve atomik işlem:
  - **Doğrudan:** Cüzdandaki USDC ödemeye yetiyorsa her zaman seçenek olarak sunulur; swap yoktur (compute limit, öncelik ücreti, alıcı ATA, `transferChecked` + `reference`). Blockhash proxy'nin `getLatestBlockhash` çağrısından gelir. Önerilen seçenek, ödeyebilen bir token varsa yine en ucuz token'dır; hiçbiri ödeyemiyorsa USDC önerilir.
  - **USDC + bir token:** USDC yetmiyor ve hiçbir token tek başına ödeyemiyorsa, USDC ödeyebildiği kadarını, bir token kalanını öder (`planUsdcTopUp`). Swap ile transfer aynı işlemdedir; swap'ın garanti çıktısı + USDC tutarı karşılamazsa işlem kurulmaz (`usdcFromEarlierSwapBaseUnits`). İmzadan önceki simülasyon tamamen başarılı olmalıdır. Bölünmüş ödemeden önce denenir.
  - **Ölçüm (11 Aralık 2026, imzasız):** Test cüzdanında doğrudan ödeme 472 B, USDC + BONK 779 B; ikisi de cüzdan penceresine kadar bütün kontrollerden ve mainnet simülasyonundan geçti. Gerçek ödeme henüz yapılmadı.
- **Bölünmüş ödeme (2 ya da 3 token):** Yalnızca hiçbir token tek başına gerçek bir teklifle ödeyemediğinde önerilir (tek token'ın tamamını ödemesi küçük tutarlarda zaten en ucuz yoldur). Önce 2 token'lı ikililer denenir; hiçbir ikili yetmezse 3 token'lı üçlüler.
  - **Plan** (`app/src/engine/splitPlan.ts`): En değerli 5 uygun token'ın ikilileri (yetmezse üçlüleri) arasından, likiditeye dayalı tahmini maliyeti en düşük olan seçilir. Ucuz token'lar bakiyelerinin yettiği kadarını, en pahalı olan kalanı öder. Bir token'a bakiyesinin değeri / 1,08'den fazla pay verilmez (ödeme akışı en fazla %7 fazla satar). Her pay için gerçek Jupiter teklifi alınır; rota yoksa sıradaki ikili denenir (en fazla 2 ikili).
  - **Ödeme** (`app/src/payment/splitFlow.ts`): Son token dışındaki her token için bir işlem, token'ı ödeyicinin USDC hesabına çevirir. Son işlem son token'ı çevirir **ve** alıcıya tam tutarı öder (atomik, yukarıdaki talimat sırasıyla). Hepsi tek `signTransactions` penceresinde imzalanır ve sırayla gönderilir; her işlem bir öncekinin onaylanmasını bekler. Swap'ı en zor olan token önce gider: başarısız olursa hiçbir şey harcanmamış olur.
  - **Yarıda kalırsa:** Sonraki bir işlem başarısız olursa alıcı ödenmez, henüz çevrilmemiş token'lar harcanmaz, gerçekleşen swap'ların USDC'si ödeyicide kalır. Onay ekranı bunu ödemeden önce söyler. Sonuç ekranı "tekrar dene" sunmaz.
  - **İmzadan önce:** Swap işlemlerinin simülasyonu başarılı olmalı. Ödeyen son işlemin simülasyonu yalnızca transfer talimatında "yetersiz bakiye" verebilir (önceki swap'ların USDC'si henüz yoktur); başka bir talimattaki aynı hata ödemeyi durdurur.
  - **Ölçüm (11 Aralık 2026, `app/scripts/split-payment-check.ts`, imzasız):** 1 USDC'nin %35/%65 bölünmesinde denenen 4 ikilinin tamamında iki işlem de sığdı (1. işlem 735–933 B, 2. işlem 1045–1175 B). Test cüzdanının BONK ve POPCAT'iyle 1 USDC'lik ödeme, cüzdan penceresine kadar olan bütün kontrollerden ve mainnet simülasyonlarından geçti. **Gerçek ödeme henüz yapılmadı.**
- **Neden `/build`:** `/order` özel talimat eklemeye izin vermez (aşağıdaki Aralık 2026 karşılaştırmasında işlem yapısı doğrulandı). `/build` yalnızca Metis onchain routing kullanır; çok ince likiditeli long-tail token'larda (ör. ~$22k likiditeli FIDA) rota bulunamayabilir ya da fiyat etkisi yüksek kalabilir.
- **Kapsam dışı:** xStock'lar (Token-2022), ExactOut, NFC.

## Değerlendirme motoru

Her token için iki şey hesaplanır:

- **Ödeme maliyeti:** Teklifteki token miktarı × CoinGecko referans fiyatı, ödeme tutarıyla karşılaştırılır.
- **Elde tutma riski:** Likidite, 24s hacim, havuz yaşı, 24s/7g trend ve listelenme durumundan olgusal etiketler.

Sonuç yeşil / sarı / kırmızı olarak gösterilir. Rota bulunamayan ya da tek işleme sığmayan token kırmızıdır. Öneri "bu ödemeyi yapmanın en ucuz yolu"dur.

### Veri kaynağı

Token listesi bağlı cüzdanın gerçek verisiyle çalışır (`app/src/engine/liveHoldings.ts`):

- **Bakiyeler:** Proxy RPC üzerinden `getBalance` (SOL) ve `getTokenAccountsByOwner` (yalnızca klasik Token Program; Token-2022 kapsam dışı). Aynı mint'in hesapları toplanır; sıfır bakiyeler ve USDC listeye girmez. USDC bakiyesi ana ekrandaki toplam için ayrıca `usdcBalance` olarak döner.
- **CoinGecko:** `/cg/pools` (sembol, ad, logo, likidite, havuz yaşı, listelenme) ve `/cg/prices` (taze fiyat), 30'arlı gruplar halinde. Ödeme tutarı yalnızca `/cg/prices` fiyatıyla hesaplanır; havuz verisindeki fiyat dakikalarca eski olabileceği için kullanılmaz.
- **SOL fiyatı:** Motor SOL için CoinGecko çağrısı yapmaz (SOL kilitlidir). tailpay ana ekranı SOL'ün dolar değerini göstermek için cüzdanda SOL varsa wrapped SOL fiyatını ayrı bir `/cg/prices` çağrısıyla alır; bu, ana ekran her açıldığında bir ek çağrıdır.
- **Token logoları:** USDC, BONK, JUP, POPCAT, SAMO ve SOL'ün görselleri uygulamayla birlikte gelir (`app/assets/coins/`). Diğer token'ların logosu `/cg/pools` yanıtındaki logo adresidir; telefon bu resmi CoinGecko'nun herkese açık resim sunucusundan proxy'ye uğramadan doğrudan yükler. "Uygulama yalnızca proxy ile konuşur" kuralının tek istisnasıdır: istekte key ya da sır yoktur, yalnızca herkese açık bir resim adresi vardır. CoinGecko'da logosu olmayan token düz renkli bir daireyle gösterilir.
- Mock veri yalnızca `EXPO_PUBLIC_USE_MOCKS=true` iken kullanılır ve `dataSource: 'mock'` olarak işaretlenir; mock fiyat canlı ödemeye hiçbir zaman geçmez.

### Ödeme maliyeti hesabı

`app/src/engine/jupiterCosts.ts`:

- **Adaylar:** `preselectCandidates` ile kilitli, toz ve likiditesi düşük token'lar elenir; CoinGecko fiyatı olan ve bakiyesi ödeme tutarının en az %103'ünü karşılayan **en fazla 5 token** seçilir (Jupiter ücretsiz planı saniyede 1 istek).
- **Teklif:** Adaylara sırayla, 1,1 sn arayla ödeme akışının kendi `quoteForToken` fonksiyonuyla Jupiter `/build` teklifi alınır (sıralama için en fazla 1 yeniden deneme). Bu teklifler yalnızca karşılaştırma içindir; onay ekranı imzadan önce teklifi tazeler.
- **Net maliyet:** `satılan token × CoinGecko fiyatı − geri dönen üstü`. Ödeme akışı %2 fazla token sattığı için fazlası USDC olarak cüzdana döner; net maliyet bu yüzden üstü düşülerek hesaplanır.
- **Sıralama:** Önce gerçek teklifi olanlar (net maliyete göre), sonra teklif alınmamış token'lar (likiditeye dayalı tahmin, `costSource: 'estimate'` ve gerekçede "tahmini" olarak işaretli), sonra seçilemeyenler, en sonda kilitli token'lar.
- **Öneri:** Yalnızca gerçek Jupiter teklifi olan token'lar arasından seçilir. Teklif alınamazsa (mock mod, geçersiz istek ya da teklif hatası) tahmine düşülür ve ekranda "tahmini" olarak gösterilir.
- **Renk:** Piyasa riski ile maliyet riskinden kötü olanı. Maliyet riski: net maliyet ödeme tutarını %3'ten fazla aşarsa sarı, %10'dan fazla aşarsa kırmızı. Rota bulunamayan token kırmızıdır ve seçilemez.
- **Henüz yok:** Listede tek işleme sığma (1232 bayt) kontrolü yapılmaz; onay ekranı bunu `maxAccounts` merdiveniyle zaten ele alır.

Kurallar:

- Kilitli token'lar (SOL, wSOL) önerilmez. SKR varsayılan olarak kilitlidir; kullanıcı Ayarlar → "Pay with SKR"ı açarsa diğer token'lar gibi sıralanır ve harcanır. Seçim telefonda saklanır (`app/src/tailpay/state/skrStore.ts`) ve ilk tekliften önce okunur. SKR klasik SPL token'dır (Token Program, 6 ondalık, dondurma yetkisi yok); 11 Aralık 2026'da gerçek Jupiter teklifiyle 0,50 USDC'lik SKR ödemesi tek işlemde 665 B ölçüldü (imzasız).
- Gerekçe her zaman görünür, karar kullanıcıdadır.
- CoinGecko verisi gösterilen her yerde atıf yapılır.
- Likidite eşikleri (CoinGecko toplam havuz rezervi): 1 M$ ve üstü derin (yeşil), 500 k$–1 M$ orta (sarı), 500 k$ altı düşük (kırmızı). Aralık 2026 mainnet verisinde BONK ~1,3 M$, POPCAT ~4,1 M$ çıktığı için derin eşiği 5 M$'dan 1 M$'a indirildi.
- Renk eşikleri (%3 / %10), aday sayısı (5) ve likiditeye dayalı tahmin oranları şimdilik bu değerlerde; mainnet test verisiyle yeniden ayarlanacak `[Açık]`.

## Veri ve önbellek

| Veri                    | Kaynak           | Önbellek                    |
| ----------------------- | ---------------- | --------------------------- |
| Jupiter teklifi         | Jupiter `/build` | Yok (her imzadan önce taze) |
| Token fiyatları (toplu) | CoinGecko        | Kısa (saniyeler)            |
| Havuz verisi            | CoinGecko        | Birkaç dakika               |
| Fiat kuru               | CoinGecko        | Birkaç dakika               |
| Bakiyeler, ödeme durumu | Solana RPC       | Yok                         |

Önbellek süreleri öneridir `[Açık]`. Proje kendi CoinGecko key'ini kullanır; önbellek dakikalık çağrı sınırı için gereklidir.

### CoinGecko çağrı bütçesi

11 Aralık 2026'da ölçüldü: `app/src/tailpay/services/coingeckoBudget.test.ts` ekranların gerçek veri fonksiyonlarını (`loadLiveWallet`, `fetchLiveQuotes`, `fetchLiveRate`) çağrıları sayan sahte bir proxy ile çalıştırır; kod değişip sayı artarsa CI'da test kırılır. `n` = cüzdandaki USDC dışı SPL token sayısı (USDC CoinGecko'ya hiç gönderilmez).

| Ekran                 | Uygulama → proxy çağrısı                                                                             | Ne zaman                                                         |
| --------------------- | ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Ana ekran             | `⌈n/30⌉` × `/cg/pools` + `⌈n/30⌉` × `/cg/prices` + cüzdanda SOL varsa 1 × `/cg/prices` (wrapped SOL) | Ana ekran her odaklandığında                                     |
| Teklifler (Quoting)   | `⌈n/30⌉` × `/cg/pools` + `⌈n/30⌉` × `/cg/prices`                                                     | Her ödemede bir kez; Jupiter teklifleri CoinGecko çağrısı yapmaz |
| Onay, gönderim, sonuç | 0                                                                                                    |                                                                  |
| Para iste (tutar)     | 1 × `/cg/fiat`                                                                                       | Ekran açılışında ve para birimi değişince                        |

Cüzdanda hiç SPL token ve SOL yoksa ana ekran CoinGecko'yu çağırmaz. 30 token'a kadar bir cüzdanla (test cüzdanı gibi) bir ödeme turu: ana ekran 3 + teklifler 2 + ödeme sonrası ana ekrana dönüş 3 = **uygulamadan proxy'ye 8 çağrı**.

Proxy bunların bir kısmını önbellekten karşılar (anahtar = sıralı adres listesi): havuz verisi 3 dk, fiyat 10 sn, fiat 5 dk. Ana ekrandan 3 dk içinde teklife geçilirse `/cg/pools` önbellekten gelir; fiyat çoğu zaman 10 sn'yi aştığı için yeniden alınır. Böylece bir ödeme turu CoinGecko'ya en fazla 8, tipik olarak ~5–6 çağrı harcar (ana ekran 3, teklif fiyatı 1, dönüşte fiyat 1–2). Vercel'de önbellek her sunucu örneğinde ayrı tutulduğu için örnekler arası paylaşım yoktur; üst sınır 8'dir. Para iste her 5 dk'da en fazla 1 CoinGecko çağrısı harcar (üç para birimi tek anahtarda).

Analyst planının dakikalık ve aylık sınırı bu tabloyla karşılaştırılmadı; plan sınırları CoinGecko panelinden doğrulanmalı `[Açık]`.

## Güvenlik

- API key'ler yalnızca proxy'nin ortam değişkenlerinde durur; APK'da ve repoda key yoktur.
- Repoda yalnızca `.env.example` bulunur; `.env` `.gitignore`'dadır.
- Proxy yalnızca gerekli uç noktalara izin verir, işlem imzalamaz, fonlara erişemez.
- İmzadan önce alıcı ve tutar QR'daki değerle karşılaştırılıp ekranda gösterilir.
- Varsayılan tutar ~0,10 $; yalnızca simülasyon yapan bir mod vardır (`EXPO_PUBLIC_SIMULATE_ONLY=true`). Canlı modda tek işlem üst sınırı `EXPO_PUBLIC_MAX_LIVE_USDC` ile (varsayılan `1.00` USDC, yalnızca canlı modda geçerli) cüzdan açılmadan önce doğrulanır.

## İlk mainnet ödemesi (9 Aralık 2026)

- **İşlem:** [`4XYCVCroTzciE6LyoncJx5iH9VyuSRLF8MhEqCYGFBpUuXWdbc4ChQPEiXnXGwvEmFVWR4BXrcWKidBQtvSy3DYi`](https://solscan.io/tx/4XYCVCroTzciE6LyoncJx5iH9VyuSRLF8MhEqCYGFBpUuXWdbc4ChQPEiXnXGwvEmFVWR4BXrcWKidBQtvSy3DYi)
- **Akış ve durum:** BONK → USDC, tek atomik işlem, tek Phantom MWA imzası, `err: null`, `finalized`.
- **Alıcı ve ATA:** Alıcıya tam `0,10 USDC` ulaştı; alıcının USDC ATA'sı mevcut değildi ve aynı işlem içinde (`CreateIdempotent`) oluşturuldu.
- **Tutarlar ve maliyet:** ~52.546 BONK satıldı, ödeyiciye `0,001701 USDC` üstü döndü; işlem ücreti `9.000 lamport`, tüketilen hesaplama birimi `300.804 CU`.
- **Önceki imzasız simülasyon (kendi cüzdanına ödeme, mevcut ATA yolu):** `maxAccounts=64` ile `1230 bayt`, `241.361 CU`.

## Long-tail token testi (Aralık 2026)

**Tarih:** 9 Aralık 2026 (`app/scripts/longtail-size-test.ts`, canlı proxy `https://proxy-murex-pi.vercel.app`, yalnızca okuma/ölçüm; hiçbir işlem imzalanmadı veya gönderilmedi).
**Kurulum:** Tutar `0,10 USDC`, ödeyici `4yfXpcyBXeqm6aA1FHoNxnXLfrDRGgdSWkikH4TxeXEs`, mevcut USDC ATA'lı alıcı `9MiYisxWjScTp1x74Ahewf3mQ7tH55Fq2ExJTd5H1oZi` ve USDC ATA'sı olmayan taze rastgele alıcı `AqQXQugadsGQBXDxb1Tzq4xaEELitVWngaihan2aLftn`, rastgele `reference` anahtarı. Tüm 11 token klasik SPL (`Tokenkeg...`) olarak RPC üzerinden doğrulandı.

| Token  | Mint                                           | Katman    | Likidite (CG)                | Rota                             | 64'te boyut              | Sığdığı `maxAccounts` | Son boyut (mevcut / yeni ATA) | 2-tx yedek | LUT | Talimat |
| ------ | ---------------------------------------------- | --------- | ---------------------------- | -------------------------------- | ------------------------ | --------------------- | ----------------------------- | ---------- | --- | ------- |
| BONK   | `DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263` | Büyük     | $1,32M                       | Evet                             | 1043 B                   | 64                    | 1043 B / 1043 B               | Hayır      | 3   | 6       |
| WIF    | `EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm` | Büyük     | $2,37M                       | Evet                             | >1232 B (derleme sınırı) | 40                    | 1047 B / 1047 B               | Hayır      | 3   | 6       |
| POPCAT | `7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr` | Büyük     | $4,13M                       | Evet                             | 1415 B                   | 40                    | 1072 B / 1072 B               | Hayır      | 3   | 6       |
| JUP    | `JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN`  | Orta      | $3,34M                       | Evet                             | 1296 B                   | 40                    | 1010 B / 1010 B               | Hayır      | 2   | 6       |
| ORCA   | `orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1kektZE`  | Orta      | $1,31M                       | Evet                             | 1204 B                   | 64                    | 1204 B / 1204 B               | Hayır      | 4   | 6       |
| WEN    | `WENWENvqqNya429ubCdR81ZmD69brwQaaBYY6p3LCpk`  | Long-tail | $344k                        | Evet                             | 1046 B                   | 64                    | 1046 B / 1046 B               | Hayır      | 4   | 6       |
| ETCHY  | `GM8EysYT8NRSsoULdeYShbRsUdhoUoiB9EN4eW3YETCH` | Long-tail | $117k                        | Evet                             | 1330 B                   | 40                    | 1014 B / 916 B\*              | Hayır      | 2   | 6       |
| Pois   | `CM65K38bqGePYkNQBjGRRDYMhyxgh9xTQg2HPQTFpump` | Long-tail | $90k                         | Evet                             | 983 B                    | 64                    | 983 B / 983 B                 | Hayır      | 3   | 9       |
| SAMO   | `7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU` | Long-tail | $87k                         | Evet                             | 652 B                    | 64                    | 652 B / 652 B                 | Hayır      | 1   | 6       |
| SILLY  | `7EYnhQoR9YM3N7UoaKRoA44Uy8JeaZV3qyouov87awMs` | Long-tail | $25k                         | Evet                             | 1134 B                   | 64                    | 1134 B / 1134 B               | Hayır      | 4   | 6       |
| FIDA   | `EchesyfXePKdLtoiZSL8pBe8Myagyy8ZRqsACNCFGnvp` | Long-tail | $22k (en büyük havuz ~$3,4k) | Hayır (`Insufficient liquidity`) | —                        | —                     | —                             | Hayır      | —   | —       |

\* `ETCHY`, `maxAccounts=64` adımında her iki alıcı için de `1330 B` olarak taştı; `shrinkIfTooLarge` her alıcı için ayrı `maxAccounts=40` teklifi istediğinde Jupiter ikinci çağrıda farklı 2-hop rota (`Meteora DLMM → 1DEX`) döndürdüğü için boyut `916 B` oldu. Aynı teklif kullanıldığında mevcut ve yeni ATA için işlem boyutu birebir aynıdır (`CreateAssociatedTokenIdempotent` her zaman eklenir).

- **BONK simülasyonu (`sigVerify: false`, `replaceRecentBlockhash: true`):** Mevcut ATA'lı alıcıda `err: null`, `246.671 CU`; ATA'sız taze alıcıda `err: null`, `240.670 CU` (slotlar arası AMM/DLMM rota farkı dahil).

**Sonuç:** Rota bulunan 10 token'ın tamamı (`10/10`, $25k–$344k likiditeli long-tail token'lar dahil) her iki alıcı senaryosunda da tek atomik v0 işleme (≤1232 bayt) sığdı ve hiçbirinde iki işlemli yedek gerekmedi (`0/10`); yalnızca en büyük havuzu ~$3,4k olan `FIDA` için Metis `/build` rota bulamadı. `maxAccounts` düşürme merdiveni kritik çalıştı: 10 token'ın 4'ü (`WIF`, `POPCAT`, `JUP`, `ETCHY`) `maxAccounts=64`'te 1232 baytı aştı ancak tamamı ilk düşüş adımı olan `maxAccounts=40`'ta (916–1072 B) rahatça sığdı. BONK simülasyonları her iki alıcıda da `~241k–247k CU` ile `400.000 CU` varsayılan sınırının belirgin biçimde altında geçti; 4-hop CLMM/DLMM rotalarında (ör. `ORCA` 1204 B, `WEN`, `SILLY`) 400k CU payı izlenmeye devam edilmelidir.

## Jupiter /build ve /order karşılaştırması (Aralık 2026)

Ölçüm `app/scripts/jupiter-build-vs-order.ts` ile 9 Aralık 2026 tarihinde, canlı mainnet teklifleri üzerinden (işlem imzalamadan/göndermeden) yapıldı. `/build` çağrıları uygulama gibi `https://proxy-murex-pi.vercel.app/jup/build` (`ExactIn`, `slippageBps=100`, `maxAccounts=64`) üzerinden, `/order` çağrıları ise anahtarsız kamuya açık `https://api.jup.ag/swap/v2/order` (`ExactIn`) ucuna doğrudan yapıldı. 4 ana token (BONK, WIF, POPCAT, JUP) ve 4 daha düşük likiditeli klasik SPL token (WEN, SAMO, SILLY, FIDA) için CoinGecko fiyatıyla ~$0,10, ~$1 ve ~$10 tutarlarında her çift 3'er kez tekrarlandı (toplam 72 çift, 66 çiftte her iki uçtan teklif alındı).

Fark formülü: `diffBps = ((buildOut - orderOut) / orderOut) * 10000` (pozitif değer `/build`'in daha fazla USDC verdiğini gösterir).

| Token  | Kategori  | Likidite (CG) | Tutar |   n | Medyan fark (bps) | Min..Maks (bps) | Ücret hariç (bps) | `/order` router                | `/order` ücreti |
| ------ | --------- | ------------: | ----: | --: | ----------------: | --------------: | ----------------: | ------------------------------ | --------------: |
| BONK   | Ana       |        $1,32M | $0,10 |   3 |             +0,70 |      -2,2..+2,3 |             -9,30 | `dflow`                        |          10 bps |
| BONK   | Ana       |        $1,32M |    $1 |   3 |            +10,91 |    +10,7..+15,3 |             +0,90 | `metis`                        |          10 bps |
| BONK   | Ana       |        $1,32M |   $10 |   3 |             +9,77 |     +8,9..+10,1 |             -0,24 | `metis`                        |          10 bps |
| WIF    | Ana       |        $2,37M | $0,10 |   3 |             +3,30 |      +2,8..+3,3 |             -6,70 | `dflow`                        |          10 bps |
| WIF    | Ana       |        $2,37M |    $1 |   3 |            +10,87 |    +10,2..+12,6 |             +0,86 | `metis`                        |          10 bps |
| WIF    | Ana       |        $2,37M |   $10 |   3 |            +10,77 |     +9,1..+11,9 |             +0,76 | `metis`                        |          10 bps |
| POPCAT | Ana       |        $4,13M | $0,10 |   3 |            +11,31 |    +10,7..+16,7 |             +1,30 | `metis`                        |          10 bps |
| POPCAT | Ana       |        $4,13M |    $1 |   3 |            +10,23 |     +9,0..+11,3 |             +0,22 | `metis`                        |          10 bps |
| POPCAT | Ana       |        $4,13M |   $10 |   3 |             +9,98 |     +9,8..+18,9 |             -0,03 | `metis`                        |          10 bps |
| JUP    | Ana       |        $3,34M | $0,10 |   3 |            +11,65 |     +6,2..+13,5 |             +1,64 | `metis`                        |          10 bps |
| JUP    | Ana       |        $3,34M |    $1 |   3 |             +8,47 |      +6,3..+9,9 |             -1,54 | `metis`                        |          10 bps |
| JUP    | Ana       |        $3,34M |   $10 |   3 |             +5,25 |      -5,4..+9,6 |             -4,76 | `metis` (`JupiterRfqV2` dahil) |          10 bps |
| WEN    | Long-tail |       $344,2k | $0,10 |   3 |            +10,29 |     +9,9..+11,3 |             +0,28 | `metis`                        |          10 bps |
| WEN    | Long-tail |       $344,2k |    $1 |   3 |             +9,44 |     +9,4..+10,5 |             -0,57 | `metis`                        |          10 bps |
| WEN    | Long-tail |       $344,2k |   $10 |   3 |            +11,48 |     +9,7..+12,2 |             +1,47 | `metis`                        |          10 bps |
| SAMO   | Long-tail |        $87,3k | $0,10 |   3 |             +3,21 |      +3,2..+4,0 |             -6,80 | `dflow`                        |          10 bps |
| SAMO   | Long-tail |        $87,3k |    $1 |   3 |            +10,81 |    +10,6..+10,9 |             +0,80 | `metis`                        |          10 bps |
| SAMO   | Long-tail |        $87,3k |   $10 |   3 |             +9,74 |      +9,6..+9,9 |             -0,27 | `metis`                        |          10 bps |
| SILLY  | Long-tail |        $25,1k | $0,10 |   3 |            +15,74 |    +10,9..+18,5 |             +5,73 | `metis`                        |          10 bps |
| SILLY  | Long-tail |        $25,1k |    $1 |   3 |            +12,54 |    +10,2..+12,9 |             +2,53 | `metis`                        |          10 bps |
| SILLY  | Long-tail |        $25,1k |   $10 |   3 |            +11,19 |     +8,9..+11,6 |             +1,18 | `metis`                        |          10 bps |
| FIDA   | Long-tail |        $22,1k | $0,10 |   3 |           -658,02 |  -698,5..-653,9 |           -667,36 | `dflow`                        |          10 bps |
| FIDA   | Long-tail |        $22,1k |    $1 |   0 | `/build` rota yok |               — |                 — | `okx`                          |          10 bps |
| FIDA   | Long-tail |        $22,1k |   $10 |   0 | `/build` rota yok |               — |                 — | `okx`                          |          10 bps |

- **Genel medyan fark:** Karşılaştırılabilir 66 çiftte **`+10,06 bps`** (IQR `+8,57..+11,24 bps`; ana token'lar `+9,93 bps`, long-tail karşılaştırılabilir çiftler `+10,22 bps`). `/order` yanıtlarının tamamında (72/72) `feeBps: 10` (`platformFee: { feeBps: 10, feeMint: USDC }`) kesintisi uygulanıyor; bu 10 bps platform ücreti hariç tutulduğunda ham yönlendirme farkının medyanı **`+0,05 bps`** (`-1,44..+1,23 bps`).
- **`/order` işlem yapısı doğrulaması:** Test cüzdanının tuttuğu BONK ($0,10) için dönen 3 canlı `/order` işlemi çözümlendi (`569` bayt v0 işlem, 2 `ComputeBudget` + 1 `DF1ow4...` talimatı, 2 ALT başvurusu; ayrıca `metis` örneğinde `721` bayt, 5 ALT). `/order` yalnızca önceden derlenmiş base64 `transaction` + `requestId` döndürür; `setupInstructions`/`swapInstruction`/`cleanupInstruction` veya çözümlenmiş `addressesByLookupTableAddress` haritası vermez (bakiye yetersizken `transaction: null`, `errorCode: 1` döner). Bu nedenle alıcı ATA oluşturma + `transferChecked` + `reference` talimatlarını eklemek ve `maxAccounts` boyut merdivenini çalıştırmak `/order` ile mümkün değildir.
- **Sonuç:** Normal ve orta likiditeli token'larda `/build` kullanmak fiyat kaybı yaratmaz; aksine `/order`'ın 10 bps platform ücreti olmadığı için medyan **+10,06 bps** daha fazla USDC çıktısı sağlar (ücret hariç fark +0,05 bps). `/build`'in tek gerçek bedeli ~$22k likiditeli FIDA gibi aşırı ince havuzlarda görülür: `/order` `dflow`/`okx` ile rota bulurken Metis-tabanlı `/build` $0,10'da -658 bps geride kalmış, $1–$10'da rota bulamamıştır (`No routes found`). Atomik tek-imza ödeme için ham talimatlar zorunlu olduğundan `/build` doğru mimari seçimdir; değerlendirme motorumuz rota bulunamayan veya yüksek maliyetli token'ları zaten kırmızı işaretleyerek kullanıcıyı bu uç durumlardan korur.

## Bekleyen testler

- **Long-tail token ödeme testi:** Düşük likiditeli gerçek token'ların kaçı tek işlemde ödenebiliyor.
- **Gerçek cüzdanla ilk ödeme testi:** Emülatörde Phantom + MWA ile 0,10 $ mainnet ödemesi, `findReference` ile doğrulama.
- **Jupiter teklif karşılaştırması:** `/build` ile `/order` arasındaki fiyat farkı.
- **CoinGecko çağrı bütçesi ölçümü:** Yapıldı, "CoinGecko çağrı bütçesi" bölümü.
