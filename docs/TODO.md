# Yapılacaklar

Görevi alan yanına adını yazar, bitince kutuyu işaretler. Teslim: **15 Aralık 2026** (son saat 23:59 UTC).

**Asla kesilmeyecekler:** mainnet'te tek işlemde ödeme ve token sıralaması.

## Kurulum ve hesaplar
- [x] Projenin kendi CoinGecko API key'ini al (Analyst plan, Vercel'de)
- [x] Jupiter API key al (ücretsiz plan, 1 istek/sn)
- [x] Mainnet RPC key al (Helius)
- [x] Android Studio + emülatör, emülatöre Phantom ve Fake Wallet
- [x] Kod dilini seç, `npx solana-mobile@latest create` ile şablonu oluştur (`expo-kit-minimal`, TypeScript)
- [x] `.env.example` ekle, `main` dalını koru (PR + `ci` zorunlu)
- [x] Test cüzdanına biraz SOL ve birkaç memecoin koy — **Uğur**

## Doğrulama testleri
- [x] Long-tail token ödeme testi: düşük likiditeli gerçek token'larla swap + ödeme tek işleme sığıyor mu (9 Aralık 2026, `app/scripts/longtail-size-test.ts`, sonuçlar `docs/TECHNICAL.md`) — **Uğur**
- [x] Gerçek cüzdanla ilk ödeme testi: emülatörde Phantom ile 0,10 $ mainnet ödemesi, `findReference` ile doğrulama (findReference doğrulaması ayrı madde) — **Uğur**
- [x] Jupiter teklif karşılaştırması: `/build` ile `/order` fiyat farkı — **Uğur**
- [x] CoinGecko çağrı bütçesi ölçümü: bir ödeme ekranı kaç çağrı harcıyor (11 Aralık 2026, `app/src/tailpay/services/coingeckoBudget.test.ts`, sonuçlar `docs/TECHNICAL.md`) — **Nazan**

## Proxy ve altyapı
- [x] Proxy iskeleti ve barındırma (Vercel: https://proxy-murex-pi.vercel.app)
- [x] CoinGecko ve Jupiter uçları, önbellek, hız sınırı
- [x] Proxy ile uygulama arasındaki veri biçimini yazılı sabitle (`docs/proxy-api.md`)
- [x] Proxy'yi yayına al, hata ve zaman aşımı davranışı
- [x] CI build ve ilk debug APK
- [ ] İmzalı release APK, temiz emülatöre kurulum testi — **Uğur**

## Öde akışı ve MWA
- [x] MWA ile cüzdana bağlanma (Fake Wallet, mainnet; imzalama ödeme akışıyla test edilecek)
- [x] Swap + alıcı hesabı + tam tutarda USDC transferi + `reference`, tek imza — **Uğur**
- [x] Onaydan hemen önce teklif tazeleme — **Uğur**
- [x] "Üstü" gösterimi — **Uğur**
- [x] QR okutma, adres yapıştırma, Solana Pay URL ayrıştırma (`expo-camera` ile kamera taraması eklendi; native paket olduğu için APK yeniden derlenmeli) — **Nazan**
- [x] Sığmayan işlemde `maxAccounts` düşürme — **Uğur**
- [ ] Bölünmüş ödeme, 2 ya da 3 token (kod ve testler hazır, imzasız mainnet kontrolünden geçti; cihazda küçük gerçek ödeme kaldı. 13 Aralık akşamına kadar çalışmazsa çıkarılacak) — **Uğur**

## Değerlendirme motoru
- [x] **ÖNCE BU (Uğur'un ödeme işi buna bağlı):** seçilen token'ın gerçek `decimals` ve `priceUsd` değerlerini `app/src/state/pay-flow-context.tsx`'e ekle — **Nazan**
- [x] Ödeme maliyeti: Jupiter teklifi × CoinGecko referans fiyatı — **Nazan**
- [x] Referansa güven + risk etiketi (yeşil/sarı/kırmızı), kilitli token'lar (risk etiketi ve gerekçeler ödeme ekranında görünüyor, kilitli token'lar teklif listesine girmiyor; güven değeri ekranda ayrıca gösterilmiyor; gerekmiyor, çünkü güvenin kaynağı olan CoinGecko listelenmesi gerekçede ve risk renginde görünüyor) — **Nazan**
- [x] Öneri: "en ucuz yol" + görünür gerekçe (tailpay'de en ucuz gerçek Jupiter teklifi öneriliyor, seçili token'ın gerekçeleri ekranda) — **Nazan**
- [x] Yalnızca simülasyon yapan mod — **Uğur**
- [x] Bölünmüş öneri, en fazla 3 token (tek token yetmediğinde en ucuz ikili, ikili yetmezse üçlü) — **Uğur**
- [x] Gerekirse iki işlemli yedek — **Uğur**

## Arayüz ve Para iste
- [x] Ekran akışı taslağı ve tasarım sistemi (tailpay arayüzü `app/src/tailpay` altında; bağlı cüzdan (#30), ödeme akışı (#31) ve Para iste (#32) bağlı, uygulama tailpay ile açılıyor; eski iskelet ekranlar tailpay cihazda denenene kadar Ayarlar → "Old screens" altında duruyor) — **Nazan**
- [x] Token kartları (kartlar canlı bakiye, CoinGecko logosu ve mint'e göre renkle çalışıyor (#30); ödeme ekranındaki kart dizisi gerçek Jupiter tekliflerinden geliyor) — **Nazan**
- [ ] Öde ekranı ve onay ekranı (tailpay'in Confirm ve Sending ekranları `executeConfirmPayment` akışına bağlandı; cihazda deneme kaldı) — **Uğur + Nazan**
- [x] Para iste: tutar → CoinGecko kuru → Solana Pay QR (tailpay'de canlı kur, yedek kur yok; QR'da yeni `reference`) — **Nazan**
- [ ] `findReference` ile "Ödendi" ekranı (`src/solanaPay/findReference.ts` ve tailpay'in kod ekranı hazır, testleri var; gerçek bir ödemeyle deneme kaldı) — **Nazan**
- [ ] SKR ile ödeme (Ayarlar'da açılır; kod ve testler hazır, gerçek ödeme kaldı) — **Uğur**. Genesis Token yapılmayacak: tailpay'in ücreti olmadığı için verilecek gerçek bir ayrıcalık yok ve Token-2022 kapsam dışı.
- [x] Cila: ikon, boş/yükleniyor/hata durumları, CoinGecko atfı (ana ekranın yükleniyor/hata durumu eklendi (#30); CoinGecko verisi gösteren bütün ekranlarda dokunulabilir atıf var; uygulama ikonu, açılış ekranı ve logo eklendi, kaynak dosyalar `assets/brand/`) — **Nazan**

## README, video ve teslim
- [x] README zorunlu bölümleri: kurulum, `.env.example`, "How CoinGecko API is used", "How Solana Mobile is used", test ortamı (11 Aralık 2026'da kodla karşılaştırılarak kontrol edildi, #36; ekran görüntüleri ve demo linkleri ayrı maddeler) — **Nazan**
- [ ] README için 2–4 ekran görüntüsü ya da GIF — **Nazan**
- [ ] README'den sıfırdan kurulum testi, APK linki — **Uğur + Nazan**
- [ ] Phantom karşılaştırma ekran kaydı — **Uğur**
- [ ] Demo senaryosu — **Uğur + Nazan**
- [ ] Demo için mainnet ödemeleri + Solscan linkleri — **Uğur**
- [ ] ≤3 dk demo videosu, herkese açık link — **Uğur + Nazan**
- [ ] Superteam Earn'de teslim — **Uğur + Nazan**

## Kesme sırası

Zaman yetmezse ilk kesilen en üstte:

1. NFC sticker
2. dApp Store yayın config'i
3. Bölünmüş ödeme
4. Ekstra fiat birimleri (EUR/TRY)
5. Genesis Token ve SKR (mümkünse tutulur)
