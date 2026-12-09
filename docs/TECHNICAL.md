# Teknik Dokümantasyon

Tap & Swap Pay'in nasıl çalıştığının kısa özeti. `[Açık]` işaretli konular henüz karar verilmemiş ya da test edilmemiştir.

## Mimari

```
Android uygulaması ──MWA──> Cüzdan (Phantom / Fake Wallet / Seed Vault)
        │
        └──> Proxy (API key'leri burada) ──> CoinGecko API
                                         ├─> Jupiter Swap V2 /build
                                         └─> Solana RPC
```

| Bileşen | Görevi | Teknoloji |
|---|---|---|
| Android uygulaması | Ekranlar, değerlendirme motoru, işlemi kurma | `npx solana-mobile@latest create` şablonu; React Native ya da Kotlin `[Açık]` |
| Cüzdan | İşlemi imzalamak | MWA |
| Proxy | Key saklama, istekleri iletme, önbellek, hız sınırı | Node + TypeScript (Hono), yerelde Node, canlıda Vercel (Fluid Compute, `docs/DEPLOY.md`) |
| CoinGecko | Fiyat, havuz verisi, likidite, hacim, trend, fiat kuru | REST API, network ID `solana` |
| Jupiter Swap V2 `/build` | Ham swap talimatları | ExactIn |
| Solana RPC | Bakiyeler, işlem gönderme, `findReference` | Helius ya da QuickNode |

Uygulama hiçbir API key taşımaz ve özel anahtar görmez. İmza yalnızca cüzdanda atılır.

## Ekranlar

- **Öde:** QR okut / adres yapıştır → token'ları sırala → öneri → tek onay → "Ödendi" + üstü.
- **Para iste:** Tutar (USD/EUR/TRY) → CoinGecko kuruyla USDC → `reference`'lı Solana Pay QR → `findReference` ile "Ödendi".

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

| Sıra | Talimat | Kaynak |
|---|---|---|
| 1 | Compute unit limit | Jupiter |
| 2 | Compute unit fiyatı | Jupiter |
| 3 | Setup | Jupiter |
| 4 | Swap | Jupiter |
| 5 | Alıcının USDC hesabını oluştur (idempotent) | Uygulama |
| 6 | Alıcıya tam tutarda USDC `transferChecked` + `reference` | Uygulama |
| 7 | Cleanup | Jupiter |
| 8 | `otherInstructions`, `tipInstruction` (varsa) | Jupiter |

Bu akış erken simülasyonlarda WIF, BONK ve POPCAT ile (681–1013 bayt, alıcıya tam 3,00 USDC), ardından mainnet'te BONK → USDC ile doğrulandı. Gerçek mainnet kullanımı alıcı ATA'sı mevcutken ~240k CU, yeni ATA oluşturulurken ~300k CU düzeyindedir. Jupiter Swap V2 `/build` yanıtı yalnızca compute unit fiyatını (`SetComputeUnitPrice`) döndürdüğü için uygulama 1. sıraya 400.000 CU limitini ekler (Jupiter limit döndürürse kopyalanmadan korunur); 400.000 CU sınırında hâlâ pay olsa da daha karmaşık rotalarda izlenmesi gereken bir sınırdır.

### Yedekler ve sınırlar

- **İki işlemli yedek:** Yalnızca atomik işlem `maxAccounts=20` adımında da 1232 bayt / hesap sınırına sığmadığında (`TransactionTooLargeError`) ve kullanıcı atomik olmama uyarısını ikinci bir açık onayla kabul ettiğinde devreye girer. A işlemi (swap → ödeyicinin USDC hesabı) ve B işlemi (alıcı ATA + `transferChecked` + `reference`) tek `signTransactions([A, B])` penceresinde imzalanır. Canlı modda önce A gönderilip onaylanır; yalnızca A onaylanırsa `getTokenAccountsByOwner` ile USDC bakiyesi ve B'nin blockhash süresi kontrol edilip B simüle edilerek gönderilir. B süresi dolarsa otomatik yeni B kurulmaz/imzalanmaz; B gerçekleşmezse USDC ödeyicide kalır ve alıcı ödenmez. Simülasyon modunda B, A'nın yayınlanmamış çıktısını göremediği için yetersiz bakiye simülasyonu açıkça not edilir.
- **Bölünmüş ödeme (en fazla 3 token):** Ayrı işlemlerle yapılır.
- **Neden `/build`:** `/order` özel talimat eklemeye izin vermez. `/build` yalnızca Metis onchain routing kullanır; bazı long-tail token'lar için rota bulunamayabilir `[Açık]`.
- **Kapsam dışı:** xStock'lar (Token-2022), ExactOut, NFC.

## Değerlendirme motoru

Her token için iki şey hesaplanır:

- **Ödeme maliyeti:** Teklifteki token miktarı × CoinGecko referans fiyatı, ödeme tutarıyla karşılaştırılır.
- **Elde tutma riski:** Likidite, 24s hacim, havuz yaşı, 24s/7g trend ve listelenme durumundan olgusal etiketler.

Sonuç yeşil / sarı / kırmızı olarak gösterilir. Rota bulunamayan ya da tek işleme sığmayan token kırmızıdır. Öneri "bu ödemeyi yapmanın en ucuz yolu"dur.

### Veri kaynağı

Token listesi bağlı cüzdanın gerçek verisiyle çalışır (`app/src/engine/liveHoldings.ts`):

- **Bakiyeler:** Proxy RPC üzerinden `getBalance` (SOL) ve `getTokenAccountsByOwner` (yalnızca klasik Token Program; Token-2022 kapsam dışı). Aynı mint'in hesapları toplanır; sıfır bakiyeler ve USDC listeye girmez.
- **CoinGecko:** `/cg/pools` (sembol, ad, likidite, havuz yaşı, listelenme) ve `/cg/prices` (taze fiyat), 30'arlı gruplar halinde. Ödeme tutarı yalnızca `/cg/prices` fiyatıyla hesaplanır; havuz verisindeki fiyat dakikalarca eski olabileceği için kullanılmaz.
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
- Kilitli token'lar (SOL, SKR vb.) önerilmez.
- Gerekçe her zaman görünür, karar kullanıcıdadır.
- CoinGecko verisi gösterilen her yerde atıf yapılır.
- Renk eşikleri (%3 / %10), aday sayısı (5) ve likiditeye dayalı tahmin oranları şimdilik bu değerlerde; mainnet test verisiyle yeniden ayarlanacak `[Açık]`.

## Veri ve önbellek

| Veri | Kaynak | Önbellek |
|---|---|---|
| Jupiter teklifi | Jupiter `/build` | Yok (her imzadan önce taze) |
| Token fiyatları (toplu) | CoinGecko | Kısa (saniyeler) |
| Havuz verisi | CoinGecko | Birkaç dakika |
| Fiat kuru | CoinGecko | Birkaç dakika |
| Bakiyeler, ödeme durumu | Solana RPC | Yok |

Önbellek süreleri öneridir `[Açık]`. Proje kendi CoinGecko key'ini kullanır; önbellek dakikalık çağrı sınırı için gereklidir.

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

| Token | Mint | Katman | Likidite (CG) | Rota | 64'te boyut | Sığdığı `maxAccounts` | Son boyut (mevcut / yeni ATA) | 2-tx yedek | LUT | Talimat |
|---|---|---|---|---|---|---|---|---|---|---|
| BONK | `DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263` | Büyük | $1,32M | Evet | 1043 B | 64 | 1043 B / 1043 B | Hayır | 3 | 6 |
| WIF | `EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm` | Büyük | $2,37M | Evet | >1232 B (derleme sınırı) | 40 | 1047 B / 1047 B | Hayır | 3 | 6 |
| POPCAT | `7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr` | Büyük | $4,13M | Evet | 1415 B | 40 | 1072 B / 1072 B | Hayır | 3 | 6 |
| JUP | `JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN` | Orta | $3,34M | Evet | 1296 B | 40 | 1010 B / 1010 B | Hayır | 2 | 6 |
| ORCA | `orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1kektZE` | Orta | $1,31M | Evet | 1204 B | 64 | 1204 B / 1204 B | Hayır | 4 | 6 |
| WEN | `WENWENvqqNya429ubCdR81ZmD69brwQaaBYY6p3LCpk` | Long-tail | $344k | Evet | 1046 B | 64 | 1046 B / 1046 B | Hayır | 4 | 6 |
| ETCHY | `GM8EysYT8NRSsoULdeYShbRsUdhoUoiB9EN4eW3YETCH` | Long-tail | $117k | Evet | 1330 B | 40 | 1014 B / 916 B\* | Hayır | 2 | 6 |
| Pois | `CM65K38bqGePYkNQBjGRRDYMhyxgh9xTQg2HPQTFpump` | Long-tail | $90k | Evet | 983 B | 64 | 983 B / 983 B | Hayır | 3 | 9 |
| SAMO | `7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU` | Long-tail | $87k | Evet | 652 B | 64 | 652 B / 652 B | Hayır | 1 | 6 |
| SILLY | `7EYnhQoR9YM3N7UoaKRoA44Uy8JeaZV3qyouov87awMs` | Long-tail | $25k | Evet | 1134 B | 64 | 1134 B / 1134 B | Hayır | 4 | 6 |
| FIDA | `EchesyfXePKdLtoiZSL8pBe8Myagyy8ZRqsACNCFGnvp` | Long-tail | $22k (en büyük havuz ~$3,4k) | Hayır (`Insufficient liquidity`) | — | — | — | Hayır | — | — |

\* `ETCHY`, `maxAccounts=64` adımında her iki alıcı için de `1330 B` olarak taştı; `shrinkIfTooLarge` her alıcı için ayrı `maxAccounts=40` teklifi istediğinde Jupiter ikinci çağrıda farklı 2-hop rota (`Meteora DLMM → 1DEX`) döndürdüğü için boyut `916 B` oldu. Aynı teklif kullanıldığında mevcut ve yeni ATA için işlem boyutu birebir aynıdır (`CreateAssociatedTokenIdempotent` her zaman eklenir).

- **BONK simülasyonu (`sigVerify: false`, `replaceRecentBlockhash: true`):** Mevcut ATA'lı alıcıda `err: null`, `246.671 CU`; ATA'sız taze alıcıda `err: null`, `240.670 CU` (slotlar arası AMM/DLMM rota farkı dahil).

**Sonuç:** Rota bulunan 10 token'ın tamamı (`10/10`, $25k–$344k likiditeli long-tail token'lar dahil) her iki alıcı senaryosunda da tek atomik v0 işleme (≤1232 bayt) sığdı ve hiçbirinde iki işlemli yedek gerekmedi (`0/10`); yalnızca en büyük havuzu ~$3,4k olan `FIDA` için Metis `/build` rota bulamadı. `maxAccounts` düşürme merdiveni kritik çalıştı: 10 token'ın 4'ü (`WIF`, `POPCAT`, `JUP`, `ETCHY`) `maxAccounts=64`'te 1232 baytı aştı ancak tamamı ilk düşüş adımı olan `maxAccounts=40`'ta (916–1072 B) rahatça sığdı. BONK simülasyonları her iki alıcıda da `~241k–247k CU` ile `400.000 CU` varsayılan sınırının belirgin biçimde altında geçti; 4-hop CLMM/DLMM rotalarında (ör. `ORCA` 1204 B, `WEN`, `SILLY`) 400k CU payı izlenmeye devam edilmelidir.

## Bekleyen testler

- **Long-tail token ödeme testi:** Düşük likiditeli gerçek token'ların kaçı tek işlemde ödenebiliyor.
- **Gerçek cüzdanla ilk ödeme testi:** Emülatörde Phantom + MWA ile 0,10 $ mainnet ödemesi, `findReference` ile doğrulama.
- **Jupiter teklif karşılaştırması:** `/build` ile `/order` arasındaki fiyat farkı.
- **CoinGecko çağrı bütçesi ölçümü:** Bir ödeme ekranının kaç çağrı harcadığı.
