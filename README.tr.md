# Mintora · Mint (Ⓜ)

[![CI](https://github.com/yagofor/mintora-discord-bot/actions/workflows/ci.yml/badge.svg)](https://github.com/yagofor/mintora-discord-bot/actions/workflows/ci.yml)
[![License: AGPL v3](https://img.shields.io/badge/license-AGPL--3.0-blue.svg)](LICENSE)

_[English](README.md)_

Para arzı **sınırlı** olan global bir Discord ekonomi botu. Her coin çift kayıtlı bir
ledger'da durur, fiyatlar gerçek bir TÜFE'yi izler ve faizi bir merkez bankası belirler.
Yetkililer para basabilir ama basmanın görünür ve ölçülebilir bedelleri vardır.

**Sunucuna ekle:** resmî bot [mintora.yagofor.space](https://mintora.yagofor.space)
adresinde çalışıyor. Bu depo onun kaynak kodunun tamamı; istersen kendi kopyanı da
çalıştırabilirsin.

- **Gerçek ekonomi:** hazine sağlığı, TÜFE ve enflasyon, Taylor benzeri politika faizi,
  güven endeksi, ekonomi "hava durumu", artan oranlı vergiler ve KDV, servet ve emlak
  vergisi. Oyuncular hepsini `/economy` ile takip eder; her kavram _Bu ne demek?_ butonuyla
  anlatılır.
- **Kariyer ve üretim:** her birinin kendi etkileşimli mini oyunu olan 10 meslek, aletler,
  gerçek arz-talepli şehir pazarı, ~40 tarif, küresel şehir ihaleleri, keşif maceraları,
  pasif işletmeler ve emlak.
- **Finans:** vadeli mevduatlı banka, kredi notlu krediler, sigorta, 12 şirketli borsa
  (limit/stop emirleri, temettü, halka arz, devre kesici) ve altın.
- **Kumarhane:** yazı-tura, zar, ilerleyen jackpot'lu slot, rulet, blackjack, mayın,
  büyük/küçük, crash, at yarışı, PvP düello, haftalık piyango ve kazı-kazan. Tüm oyunlar
  doğrulanabilir adil; oyuncular kişisel kayıp limiti koyabilir.
- **İlerleme:** global seviye ve prestij, günlük/haftalık görevler, 60+ kademeli başarım,
  30 günlük sezon kartı, sunucu ve global sıralamalar, seriler ve davet sistemi.
- **Mağaza ve varlıklar:** tüketilebilirler, yükseltmeler, kozmetikler, numaralı koleksiyon
  eşyaları, kasalar, evcil hayvanlar, günün fırsatları, karaborsa, mezat evi ve takas.
- **Kendini yöneten destek sunucusu:** kurulum, doğrulama, rol senkronu, ticket, AutoMod ve
  raid koruması, canlı sıralama ve haber kanalları, otomatik çekiliş ve canlı etkinlikler.
- **Moderasyon:** sebebi DM ile bildirilen bot yasakları ve itiraz sistemi.
- **Web panel:** Discord girişi ve rol tabanlı yetkiler, canlı dashboard, kullanıcı ve
  işlem araçları, etki önizlemeli basma/yakma, tüm ayarlar ve audit log.
- **7 dil:** English, Türkçe, Deutsch, Español, Français, Português (BR) ve Русский; slash
  komut adları dahil. Tüm ekranlar **Components V2** ve 340 özel emojiden oluşan bir setle
  çizilir.

## Kendi kopyanı çalıştırmak

Kopyanın kendi Discord uygulaması, kendi adı ve görselleri
([TRADEMARKS.md](TRADEMARKS.md)) ve kendi yasal sayfaları
([docs/DEPLOY.md](docs/DEPLOY.md#legal-pages)) olmalı.

```bash
cp .env.example .env
```

Discord bilgilerini doldurun, sonra:

```bash
docker compose up -d --build
```

```bash
pnpm commands:deploy
```

Ayrıntılı kurulum için [docs/DEPLOY.md](docs/DEPLOY.md) dosyasına bakın.

## Dokümanlar (İngilizce)

- [docs/DEPLOY.md](docs/DEPLOY.md): Discord uygulaması, ortam değişkenleri, Docker,
  migration, komutlar, emojiler.
- [docs/ECONOMY.md](docs/ECONOMY.md): para arzı, TÜFE, faiz, vergiler, para giriş-çıkışları,
  simülatör.
- [docs/ADMIN.md](docs/ADMIN.md): yetkili rolleri, `/admin` komutları, web panel, emoji
  senkronu.

## Klasör yapısı

```
apps/bot             Discord gateway + shard'lar: komutlar, bileşenler, destek sunucusu olayları
apps/worker          tek zamanlayıcı süreç (para politikası, faiz, vergiler, etkinlikler…)
apps/web             Next.js yetkili paneli + herkese açık sayfalar
packages/core        tüm iş mantığı (ledger, para politikası, meslekler, pazar, borsa, kumarhane…)
packages/db          Drizzle şeması, migration'lar
packages/i18n        dil dosyaları ve Discord komut çevirileri
packages/discord-ui  Components V2 kiti, canvas çizimleri, özel emojiler, REST bildirici
packages/config      ortam şeması ve marka ayarları
scripts/simulate.js  ekonomi simülatörü
```

## Geliştirme

```bash
pnpm install
```

```bash
pnpm db:local && pnpm db:migrate && pnpm db:seed
```

```bash
pnpm dev
```

```bash
pnpm lint && pnpm test
```

Ekonomi ayarlarını değiştirmeden önce dengeyi simülatörle kontrol edin:

```bash
pnpm sim --agents 300 --days 30
```

Oyun içi paranın gerçek bir değeri yoktur; gerçek parayla alınamaz, satılamaz ve
bozdurulamaz.

## Katkıda bulunmak

Hata bildirimleri, çeviriler ve pull request'ler memnuniyetle karşılanır. Başlamadan önce
[CONTRIBUTING.md](CONTRIBUTING.md) ve [Davranış Kuralları](CODE_OF_CONDUCT.md) dosyalarını
oku (İngilizce).

Bir güvenlik açığı mı buldun? Lütfen issue açma; [SECURITY.md](SECURITY.md) dosyasındaki
adımları izle.

## Lisans

Telif hakkı © 2026 YaGo ve Mintora katkıcıları.

Mintora özgür bir yazılımdır. [GNU Affero Genel Kamu Lisansı v3.0](LICENSE) koşullarıyla
dağıtabilir ve değiştirebilirsin. Değiştirilmiş bir sürümü herkese açık bir bot veya site
olarak çalıştırırsan, AGPL kaynak kodunu kullanıcılarına sunmanı şart koşar.

Mintora adı ve logosu bu lisansa dahil değildir; bkz. [TRADEMARKS.md](TRADEMARKS.md).
Emoji setinde Microsoft'un Fluent Emoji çizimleri (MIT) kullanılır; bkz.
[EMOJI-NOTICE.md](packages/discord-ui/assets/EMOJI-NOTICE.md).
