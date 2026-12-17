# Değişiklik günlüğü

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
