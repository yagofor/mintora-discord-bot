# Değişiklik günlüğü

## 1.3.0 - 2026-12-21

### ✨ Yeni

- **Bildirim ayarları:** `/ayarlar` ekranında yeni bir **Bildirimler** sekmesi var. Hangi DM'leri alacağını tek tek seç: para transferleri, banka, soygunlar, piyasalar, ödüller ve günlük, enerji ve oy hatırlatıcıları. Hızlı düğmelerle hepsini açabilir, yalnızca önemlileri bırakabilir ya da hepsini kapatabilirsin. Yasaklama ve itiraz mesajları her zaman gelir.
- **Yeni `/borsa` panosu:** borsa artık `/pazar` gibi görünüyor ve çalışıyor: her şirket için fiyat, 24 saatlik değişim ve mini grafik içeren görsel pano; tüm hisseler, üretim, hizmetler ve kendi hisselerin için sekmeler; sayfalar; en çok yükselen ve en çok düşen özeti. Alış, satış, emirler, halka arzlar ve grafikler eskisi gibi çalışır.

### ⚖️ Denge

Mintora ekonomisi şansa ve pasif gelire, gerçekten oynamaktan çok daha fazla para ödüyordu. Bu güncellemeyle çalışmak, ihaleler, üretim ve pazar ana kazanç yolu oluyor.

- **Çalışmak daha çok kazandırıyor:** hizmet mesleklerinin maaşları %60 arttı; madenci, çiftçi, oduncu ve balıkçılar vardiya başına yaklaşık %50 daha fazla topluyor. Mağazadaki yiyecekler %50 pahalandı, böylece enerjinin değeri aynı kalıyor.
- **İşletmeler:** gelir yaklaşık %70 düştü, işletme giderleri %25'e çıktı. Bir işletme artık birkaç gün yerine yaklaşık 3–4 haftada kendini amorti ediyor. Her işletmeden yalnızca bir tane sahibi olabilirsin; otomatik yönetici 300.000'e çıktı ve yalnızca son 48 saatte oynamış oyuncular için toplama yapıyor.
- **Kasalar:** kasalardan çıkan para keseleri çok daha küçük (efsanevi 60k–200k, destansı 15k–45k, sezon 20k–60k, nadir 3k–9k, sıradan 500–1.500); eşya düşüşleri değişmedi. Destansı ve efsanevi kasalar mağazada ucuzladı (200k ve 1M). Kasalar artık günlük fırsatlarda çıkmıyor, kara borsa da efsanevi kasayı mağaza fiyatının altında satmıyor.
- **Sezon:** sezon ödülleri artık 250k / 125k / 50k / 20k. Ücretsiz yol sıradan, nadir ve destansı kasa veriyor; premium bilet 250.000 ve daha az üst seviye kasa veriyor, yine efsanevi kasayla bitiyor.
- **Oylar:** bir oy 1.000 para veriyor; oy kasaları her 5. (sıradan) ve 14. (nadir) oyda geliyor.
- Haftalık ödül 5.000, aylık ödül 15.000. Başarımların üst kademelerindeki para ödülleri düştü.
- Casino'da başlangıç bahis limiti 10.000.

### 🐛 Düzeltmeler

- Aynı borsa haberi (işlem durdurma) her on dakikada bir yeniden gönderiliyordu. Durdurulan bir hisse aynı hareket yüzünden tekrar durdurulmuyor ve hiçbir haber iki kez gönderilmiyor.
- Sektör haberleri sakinleşti: daha az manşet, aynı sektör hakkında birkaç saat içinde zıt haber yok ve fiyat sıçramaları daha küçük.
- Çekiliş kazançları artık DM ile bildiriliyor.
- DM'lerin kapalıysa geciken kredi uyarıları gelen kutunda tutuluyor.

## 1.2.1 - 2026-12-17

### ⚖️ Denge

- **İşletme geliri:** işletme geliri artık Mintora'da ne kadar kişinin oynadığına göre belirleniyor: az oyuncu aktifken daha düşük olur, daha çok kişi oynadıkça yeniden tam ödenir.
- Banka mevduat faizi artık enflasyonla birlikte yükselmiyor; fiyatlar artarken krediler yine pahalılaşır.
- Oyuncuların elindeki para fiyatların karşıladığından çok fazlaysa ödüller yarıya kadar (önceden %80'e kadar) azalabilir.
- Bir haftadır oynamayan oyuncuların parası artık herkes için fiyatları yükseltmiyor.

## 1.2.0 - 2026-12-14

### ✨ Yeni

- **`/oy`:** top.gg'de 12 saatte bir Mintora'ya oy ver; para, enerji ve XP kazan. Oylar seri oluşturur (her oy +%10, en fazla +%100), her 3. ve 7. oyda kasa düşer; top.gg hafta sonu çarpanında ödül ikiye katlanır. İsteğe bağlı **oy hatırlatıcısı** bir sonraki oy açıldığında DM atar (`/oy` veya `/ayarlar`).
- **Hiçbir para açıklamasız gelmez:** sezon ödülleri, piyango kazancı, ihale ödemeleri ve sen yokken gelen diğer paralar DM ile bildirilir; DM'lerin kapalıysa bir sonraki komutunda sana özel gösterilir.
- `/enerji` ekranına yenile düğmesi eklendi.
- **Sunucu duyuruları:** sunucu yöneticileri `/sunucu` ile bir kanal seçerek Mintora güncellemelerini ve sezon sonuçlarını sunucunun dilinde alabilir.

### 🔧 İyileştirmeler

- İş mini oyunlarında yeniden %100 yapılabiliyor: süre hedefleri artık Discord'un tıklama gecikmesini hesaba katıyor (hasat, balıkçılık, ritim ve diğerleri).
- Envanterden açılan kasanın içinden çıkanlar eşya kartının üzerinde gösteriliyor.
- Casino'da `hepsi`, cüzdanın tamamını değil koyabileceğin en yüksek bahsi (VIP ve günlük kayıp limiti) kullanır.
- Mağaza yalnızca alabileceğin miktarları sunar.

### ⚖️ Denge

- Aynı türdeki global bonuslar artık üst üste binmez; tekrar gelen ihale bonusu mevcut bonusun süresini uzatır.
- İhalenin sunucu çapındaki bonusu için en az 3 katılımcı gerekir.
- Sezon ödülleri için en az 5.000 sezon XP'si gerekir ve ödüller katılımcı sayısına göre ölçeklenir.
- Yemek tarifleri daha az XP verir (yemek zaten harcadığından fazla enerji kazandırıyor).
- Enflasyonu sessizce artıran bir hata düzeltildi.

### 🐛 Düzeltmeler

- Discord bağlantısı anlık koptuğunda bot artık kapanmıyor; ağ hatasından sonra canlı durum / sıralama panoları yeniden gönderilmiyor.
- Sunucu sıralamalarında boş son sayfalar gösterilmiyor.

## 1.1.0 - 2026-11-10

### ✨ Yeni

- **Bota sor:** @Mintora'yı etiketleyip komutlar, eşyalar, fiyatlar, meslekler, işletmeler, hisseler ya da ekonomi hakkında istediğini sor — cevap canlı oyun verisinden, senin dilinde gelir.
- **Yeni pazar panosu:** 24 saatlik trendli fiyat kutucukları, mini grafikler, elindeki miktar ve 🎒 _Eşyalarım_ sekmesi. Tek dokunuşla hepsini sat.
- **Her yerde miktar önerileri:** para ve adet alanları _Hepsi / Yarısı / %25_ seçeneklerini tam değeriyle önerir; `hepsi`, `yarısı`, `%25`, `2,5k` her dilde çalışır.
- **İskambil kartları:** blackjack ve büyük mü küçük mü artık gerçek kart görselleriyle.
- **Kendi dilinde oku:** canlı etkinlikler, çekilişler ve changelog paylaşımları da ekonomi haberleri gibi çeviri menüsüne kavuştu.
- **Canlı durum:** botun durumu ekonomi havası, en hareketli hisse, jackpot, piyango ve son manşet arasında döner.

### 🔧 İyileştirmeler

- `/market sell` yalnızca sende olan eşyaları, satabileceğin adetle listeler.
- `/stocks sell` hisselerinin `hepsi` / `yarısı` / `%25`'ini kabul eder.
- Yeni Mintora emoji seti, coin logosu ve profil görseli.

### 🐛 Düzeltmeler

- Kartların içindeki emojiler (blackjack, büyük mü küçük mü) bozuk metin olarak görünüyordu.
- Satış miktarına `hepsi` / `all` yazmak reddediliyordu.
