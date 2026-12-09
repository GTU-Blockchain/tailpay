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

Bu akış WIF, BONK ve POPCAT ile simülasyonda doğrulandı (681–1013 bayt, ~120–142k CU, alıcıya tam 3,00 USDC). Jupiter Swap V2 `/build` yanıtı yalnızca compute unit fiyatını (`SetComputeUnitPrice`) döndürdüğü için uygulama 1. sıraya 400.000 CU limitini ekler (Jupiter limit döndürürse kopyalanmadan korunur).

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

Kurallar:
- Kilitli token'lar (SOL, SKR vb.) önerilmez.
- Gerekçe her zaman görünür, karar kullanıcıdadır.
- CoinGecko verisi gösterilen her yerde atıf yapılır.
- Renk eşikleri ve sıralama formülü `[Açık]`; test verisiyle ayarlanacak.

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

## Bekleyen testler

- **Long-tail token ödeme testi:** Düşük likiditeli gerçek token'ların kaçı tek işlemde ödenebiliyor.
- **Gerçek cüzdanla ilk ödeme testi:** Emülatörde Phantom + MWA ile 0,10 $ mainnet ödemesi, `findReference` ile doğrulama.
- **Jupiter teklif karşılaştırması:** `/build` ile `/order` arasındaki fiyat farkı.
- **CoinGecko çağrı bütçesi ölçümü:** Bir ödeme ekranının kaç çağrı harcadığı.
