# Tap & Swap Pay

Cüzdanındaki herhangi bir token'la, herhangi bir Solana Pay isteğini **tek dokunuşla ve tam USDC olarak** öde.

Tap & Swap Pay, Solana Mobile (Seeker) için yapılmış native bir Android uygulamasıdır. Bir ödeme QR'ı okutursun; uygulama cüzdanındaki token'lara bakar, **CoinGecko verisiyle** hangisiyle ödemenin en mantıklı olduğunu önerir ve swap + ödemeyi **tek bir işlemde, tek imzayla** yapar. Alıcıya her zaman istenen tutarda USDC gider.

> CoinGecko × Superteam **Long Tail** hackathon'u, *Seeker Mobile Apps with CoinGecko Data* track'i için geliştirildi.

## Problem

Solana Pay ile ödeme yapmak için elinde tam olarak istenen token'dan (genelde USDC) yeterince olması gerekir. Cüzdanında dağınık memecoin ve long-tail token'lar varsa önce başka bir uygulamaya gidip swap yapman, sonra geri dönmen gerekir. Hangi token'la ödemenin daha ucuz ya da daha mantıklı olduğunu da kimse söylemez.

## Çözüm

- **Öde:** QR okut ya da adres yapıştır → uygulama token'larını sıralar → önerilen token'la tek onay → alıcıya tam USDC.
- **Akıllı öneri:** Her token için ödeme maliyeti (piyasa referansına göre) ve risk etiketi (yeşil / sarı / kırmızı) gösterilir. Gerekçe her zaman görünür, karar senindir.
- **Para iste:** Tutarı gir (USD / EUR / TRY), uygulama Solana Pay QR'ı üretir, ödeme gelince "Ödendi" der.
- **Güvenli:** Swap yeterli USDC üretmezse işlemin tamamı geri alınır; yarım kalmış ödeme olmaz. SOL, SKR gibi token'lar varsayılan olarak kilitlidir ve önerilmez.

## Ekran görüntüleri

_Yakında (2–4 ekran görüntüsü ya da GIF)._

## Demo

- APK: _yakında_
- Demo videosu (≤3 dk): _yakında_

## How CoinGecko API is used

CoinGecko verisi önerinin kendisidir:

- **Referans fiyat:** Jupiter teklifindeki token miktarı CoinGecko fiyatıyla karşılaştırılır; böylece her token için "bu ödemenin piyasaya göre maliyeti" hesaplanır.
- **Referansa güven:** Hacim ve havuz sayısı düşükse referans fiyat zayıf kabul edilir ve kullanıcıya gösterilir.
- **Risk etiketi:** Likidite, 24 saatlik hacim, havuz yaşı, 24s/7g trend ve listelenme durumu onchain havuz verisinden okunur (ör. "havuz bu sabah açılmış, 1,3k $ likidite, −%20").
- **Fiat kuru:** "Para iste" ekranında USD / EUR / TRY tutarı USDC'ye çevrilir.

CoinGecko verisi gösterilen her yerde CoinGecko'ya atıf yapılır.

## How Solana Mobile is used

- `npx solana-mobile@latest create` şablonuyla başlatılmış native Android uygulaması.
- Cüzdan bağlama ve imzalama **Mobile Wallet Adapter (MWA)** ile; Seeker'da Seed Vault ile uyumlu.
- Ödemeler **Solana Pay** standardıyla (`reference` + `findReference`) yapılır ve doğrulanır.
- Swap Jupiter Swap V2 ile, USDC transferiyle **aynı işlemde** yapılır.
- Bonus: Genesis Token ayrıcalığı ve SKR desteği (planlanıyor).

## Kurulum

Hızlı başlangıç (~15 dk):

```bash
npm run install:all
npm run doctor
cp app/.env.example app/.env
```

- Yalnızca uygulama geliştirme için `app/.env` içinde yayındaki proxy kullanılabilir (`https://proxy-murex-pi.vercel.app`); API key gerekmez.
- Yerel proxy + Android emülatör (Fake Wallet / Phantom + MWA), `http://10.0.2.2:8787` bağlantısı, kendi API key'lerini alma ve sık karşılaşılan hatalar için ayrıntılı rehber: **[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)**.

## Test ortamı

Phantom ve Fake Wallet ile Android emülatöründe test edildi. MWA standart olduğu için Seeker'daki Seed Vault ile uyumludur. Varsayılan ödeme tutarı ~0,10 $'dır; yalnızca simülasyon yapan bir mod da vardır.

> Not: Her token harcaması çoğu ülkede vergisel bir elden çıkarma sayılabilir.

## Dokümanlar

- [DEVELOPMENT.md](docs/DEVELOPMENT.md): yerel kurulum, emülatör, MWA cüzdan ve sorun giderme
- [TEAM.md](docs/TEAM.md): ekip iş akışı, modül haritası ve hız sınırları
- [DEPLOY.md](docs/DEPLOY.md): proxy (Vercel) ve Release APK dağıtımı
- [TECHNICAL.md](docs/TECHNICAL.md): mimari ve ödeme akışı
- [TODO.md](docs/TODO.md): yapılacaklar listesi
