# Yapılacaklar

Görevi alan yanına adını yazar, bitince kutuyu işaretler. Teslim: **15 Aralık 2026** (son saat 23:59 UTC).

**Asla kesilmeyecekler:** mainnet'te tek işlemde ödeme ve token sıralaması.

## Kurulum ve hesaplar
- [ ] Projenin kendi CoinGecko API key'ini al (form 12 Aralık 23:59 UTC'de kapanıyor)
- [ ] Jupiter API key al
- [ ] Mainnet RPC key al (Helius ya da QuickNode)
- [ ] Android Studio + emülatör, emülatöre Phantom ve Fake Wallet
- [ ] Kod dilini seç, `npx solana-mobile@latest create` ile şablonu oluştur
- [ ] `.env.example` ekle, `main` dalını koru
- [ ] Test cüzdanına biraz SOL ve birkaç memecoin koy

## Doğrulama testleri
- [ ] Long-tail token ödeme testi: düşük likiditeli gerçek token'larla swap + ödeme tek işleme sığıyor mu
- [ ] Gerçek cüzdanla ilk ödeme testi: emülatörde Phantom ile 0,10 $ mainnet ödemesi, `findReference` ile doğrulama
- [ ] Jupiter teklif karşılaştırması: `/build` ile `/order` fiyat farkı
- [ ] CoinGecko çağrı bütçesi ölçümü: bir ödeme ekranı kaç çağrı harcıyor

## Proxy ve altyapı
- [ ] Proxy iskeleti ve barındırma
- [ ] CoinGecko ve Jupiter uçları, önbellek, hız sınırı
- [ ] Proxy ile uygulama arasındaki veri biçimini yazılı sabitle
- [ ] Proxy'yi yayına al, hata ve zaman aşımı davranışı
- [ ] CI build ve ilk debug APK
- [ ] İmzalı release APK, temiz emülatöre kurulum testi

## Öde akışı ve MWA
- [ ] MWA ile cüzdana bağlanma
- [ ] Swap + alıcı hesabı + tam tutarda USDC transferi + `reference`, tek imza
- [ ] Onaydan hemen önce teklif tazeleme
- [ ] "Üstü" gösterimi
- [ ] QR okutma, adres yapıştırma, Solana Pay URL ayrıştırma
- [ ] Sığmayan işlemde `maxAccounts` düşürme
- [ ] Bölünmüş ödeme, ayrı işlemler (olmalı)

## Değerlendirme motoru
- [ ] Ödeme maliyeti: Jupiter teklifi × CoinGecko referans fiyatı
- [ ] Referansa güven + risk etiketi (yeşil/sarı/kırmızı), kilitli token'lar
- [ ] Öneri: "en ucuz yol" + görünür gerekçe
- [ ] Yalnızca simülasyon yapan mod
- [ ] Bölünmüş öneri, en fazla 3 token (olmalı)
- [ ] Gerekirse iki işlemli yedek

## Arayüz ve Para iste
- [ ] Ekran akışı taslağı ve tasarım sistemi
- [ ] Token kartları
- [ ] Öde ekranı ve onay ekranı
- [ ] Para iste: tutar → CoinGecko kuru → Solana Pay QR
- [ ] `findReference` ile "Ödendi" ekranı
- [ ] Genesis Token ve SKR (olmalı)
- [ ] Cila: ikon, boş/yükleniyor/hata durumları, CoinGecko atfı

## README, video ve teslim
- [ ] README zorunlu bölümleri: kurulum, `.env.example`, "How CoinGecko API is used", "How Solana Mobile is used", test ortamı
- [ ] README için 2–4 ekran görüntüsü ya da GIF
- [ ] README'den sıfırdan kurulum testi, APK linki
- [ ] Phantom karşılaştırma ekran kaydı
- [ ] Demo senaryosu
- [ ] Demo için mainnet ödemeleri + Solscan linkleri
- [ ] ≤3 dk demo videosu, herkese açık link
- [ ] Superteam Earn'de teslim

## Kesme sırası

Zaman yetmezse ilk kesilen en üstte:

1. NFC sticker
2. dApp Store yayın config'i
3. Bölünmüş ödeme
4. Ekstra fiat birimleri (EUR/TRY)
5. Genesis Token ve SKR (mümkünse tutulur)
