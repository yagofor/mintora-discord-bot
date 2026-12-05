/**
 * Terms of Service and Privacy Policy. Every statement here must match what
 * the code actually does — update this file whenever data collection,
 * retention or intents change (see docs/DEPLOY.md, "Legal pages").
 *
 * Placeholders: {bot} bot name, {currency} currency name, {contact} contact line.
 * A section is { h: heading, p?: [paragraphs], list?: [items] }.
 */

export const LEGAL_UPDATED = '2026-11-13';

const TERMS = {
  en: {
    title: 'Terms of Service',
    intro: [
      'These Terms govern your use of the {bot} Discord bot, its support server and this website (together, the "Service"). By adding {bot} to a server or using any of its commands, you agree to these Terms and to our Privacy Policy. If you do not agree, do not use the Service.',
    ],
    sections: [
      {
        h: '1. Who can use the Service',
        p: [
          'You must meet the minimum age required by Discord in your country and follow the Discord Terms of Service and Community Guidelines. If you add {bot} to a server, you confirm you have permission to do so.',
        ],
      },
      {
        h: '2. What the Service is',
        p: [
          '{bot} is a free, global economy game played through Discord commands. Your progress is shared across every server the bot is in. Features, prices, rewards, interest rates and game rules can change at any time, including through the automatic central bank that adjusts the in-game economy.',
          'The Service is provided free of charge. We do not sell {currency}, items or any other in-game advantage for real money.',
        ],
      },
      {
        h: '3. Virtual currency and items',
        list: [
          '{currency}, items, shares, properties, pets and every other in-game asset are virtual. They have no real-world monetary value and you do not own them.',
          '{currency} and in-game assets can never be bought, sold or exchanged for real money, cryptocurrency, gift cards or the currency of another bot or service. Trading them outside the game is forbidden.',
          'We may adjust, remove or reset balances and assets, for example to fix a bug, reverse abuse or rebalance the economy.',
        ],
      },
      {
        h: '4. Casino games',
        p: [
          'Casino games, the lottery and duels use only virtual {currency}. No real money can be wagered or won, and nothing won has any real-world value. Results are generated with a provably fair system that you can verify with /fair. These games are entertainment, not gambling.',
        ],
      },
      {
        h: '5. Acceptable use',
        p: ['You must not:'],
        list: [
          'use self-bots, macros, scripts or any automation to run commands;',
          'use alternative accounts to collect rewards or move value to another account;',
          'exploit bugs or glitches; report them in the support server instead;',
          'trade in-game assets for anything outside the game (see section 3);',
          'use the bot to harass, spam or impersonate others, or to break Discord rules;',
          'try to disrupt, overload or reverse-engineer the Service or access data that is not yours.',
        ],
      },
      {
        h: '6. Enforcement and appeals',
        p: [
          'If you break these Terms we may warn you, remove gains, freeze or reset your account, or ban you from the Service, temporarily or permanently. When we ban you, the bot tries to tell you by direct message, and you can appeal with the button in that message when the ban is appealable. Server owners can be blocked if their server is used for abuse.',
        ],
      },
      {
        h: '7. Server owners',
        p: [
          'Server administrators can turn modules off and change server settings. You are responsible for how the bot is used in your server. You can remove {bot} at any time by kicking it; see the Privacy Policy for what happens to the data.',
        ],
      },
      {
        h: '8. Availability and warranty',
        p: [
          'The Service is provided "as is" and "as available", without warranties of any kind. It may be interrupted, changed or discontinued at any time, and in-game data may be lost. To the maximum extent permitted by law, we are not liable for any indirect or consequential damages, or for the loss of virtual currency or items.',
        ],
      },
      {
        h: '9. Not affiliated with Discord',
        p: ['{bot} is an independent project. It is not made, endorsed or sponsored by Discord Inc.'],
      },
      {
        h: '10. Changes to these Terms',
        p: [
          'We may update these Terms. The date at the top shows the latest version. Important changes will be announced in the support server. Continuing to use the Service after a change means you accept it.',
        ],
      },
      {
        h: '11. Governing law',
        p: [
          'These Terms are governed by the laws of the Republic of Türkiye, without prejudice to mandatory consumer protection rules of the country where you live.',
        ],
      },
      { h: '12. Contact', p: ['{contact}'] },
    ],
  },
  tr: {
    title: 'Hizmet Koşulları',
    intro: [
      'Bu Koşullar; {bot} Discord botunun, destek sunucusunun ve bu web sitesinin (birlikte "Hizmet") kullanımını düzenler. {bot}\'u bir sunucuya ekleyerek veya komutlarından birini kullanarak bu Koşulları ve Gizlilik Politikamızı kabul etmiş olursun. Kabul etmiyorsan Hizmeti kullanma.',
    ],
    sections: [
      {
        h: '1. Hizmeti kimler kullanabilir',
        p: [
          "Ülkende Discord için geçerli olan asgari yaş şartını karşılamalı, Discord Hizmet Koşulları'na ve Topluluk Kuralları'na uymalısın. {bot}'u bir sunucuya ekliyorsan buna yetkin olduğunu kabul edersin.",
        ],
      },
      {
        h: '2. Hizmet nedir',
        p: [
          '{bot}, Discord komutlarıyla oynanan ücretsiz ve küresel bir ekonomi oyunudur. İlerlemen, botun bulunduğu tüm sunucularda ortaktır. Özellikler, fiyatlar, ödüller, faiz oranları ve oyun kuralları her zaman değişebilir; buna oyun ekonomisini otomatik olarak ayarlayan merkez bankası da dahildir.',
          'Hizmet ücretsizdir. {currency}, eşya veya herhangi bir oyun içi avantaj gerçek para karşılığında satılmaz.',
        ],
      },
      {
        h: '3. Sanal para ve eşyalar',
        list: [
          '{currency}, eşyalar, hisseler, mülkler, evcil hayvanlar ve diğer tüm oyun içi varlıklar sanaldır. Gerçek dünyada hiçbir parasal değerleri yoktur ve senin mülkiyetinde değildir.',
          '{currency} ve oyun içi varlıklar hiçbir zaman gerçek para, kripto para, hediye kartı ya da başka bir bot veya hizmetin parası karşılığında alınamaz, satılamaz veya takas edilemez. Oyun dışında ticaretleri yasaktır.',
          'Bakiyeleri ve varlıkları düzeltebilir, kaldırabilir veya sıfırlayabiliriz; örneğin bir hatayı gidermek, kötüye kullanımı geri almak veya ekonomiyi dengelemek için.',
        ],
      },
      {
        h: '4. Kumarhane oyunları',
        p: [
          'Kumarhane oyunları, piyango ve düellolar yalnızca sanal {currency} ile oynanır. Gerçek para yatırılamaz veya kazanılamaz; kazanılan hiçbir şeyin gerçek değeri yoktur. Sonuçlar /fair ile doğrulayabileceğin kanıtlanabilir adil bir sistemle üretilir. Bu oyunlar kumar değil, eğlencedir.',
        ],
      },
      {
        h: '5. Kabul edilebilir kullanım',
        p: ['Şunları yapmamalısın:'],
        list: [
          'komutları çalıştırmak için self-bot, makro, betik veya başka bir otomasyon kullanmak;',
          'ödül toplamak veya başka bir hesaba değer aktarmak için yan hesap kullanmak;',
          'hata ve açıklardan yararlanmak (bunları destek sunucusunda bildir);',
          'oyun içi varlıkları oyun dışındaki herhangi bir şeyle takas etmek (bkz. madde 3);',
          'botu başkalarını taciz etmek, spam yapmak, başkasını taklit etmek veya Discord kurallarını çiğnemek için kullanmak;',
          'Hizmeti bozmaya, aşırı yüklemeye veya tersine mühendislik yapmaya ya da sana ait olmayan verilere erişmeye çalışmak.',
        ],
      },
      {
        h: '6. Yaptırımlar ve itiraz',
        p: [
          'Bu Koşulları ihlal edersen seni uyarabilir, kazançlarını geri alabilir, hesabını dondurabilir veya sıfırlayabilir ya da Hizmetten geçici veya kalıcı olarak yasaklayabiliriz. Yasaklandığında bot seni özel mesajla bilgilendirmeye çalışır; yasak itiraz edilebilir türdeyse bu mesajdaki düğmeyle itiraz edebilirsin. Kötüye kullanım için kullanılan sunucular engellenebilir.',
        ],
      },
      {
        h: '7. Sunucu sahipleri',
        p: [
          "Sunucu yöneticileri modülleri kapatabilir ve sunucu ayarlarını değiştirebilir. Botun sunucunda nasıl kullanıldığından sen sorumlusun. {bot}'u istediğin zaman sunucudan atarak kaldırabilirsin; verilere ne olduğu Gizlilik Politikası'nda açıklanmıştır.",
        ],
      },
      {
        h: '8. Erişilebilirlik ve garanti',
        p: [
          'Hizmet "olduğu gibi" ve "erişilebildiği ölçüde", hiçbir garanti olmaksızın sunulur. Her an kesintiye uğrayabilir, değişebilir veya sonlandırılabilir; oyun içi veriler kaybolabilir. Yasaların izin verdiği en geniş ölçüde, dolaylı zararlardan ve sanal para veya eşya kaybından sorumlu değiliz.',
        ],
      },
      {
        h: '9. Discord ile bağlantı',
        p: [
          '{bot} bağımsız bir projedir; Discord Inc. tarafından yapılmamış, onaylanmamış veya desteklenmemiştir.',
        ],
      },
      {
        h: '10. Koşullardaki değişiklikler',
        p: [
          'Bu Koşulları güncelleyebiliriz. En güncel sürümün tarihi sayfanın başında yazar. Önemli değişiklikler destek sunucusunda duyurulur. Değişiklikten sonra Hizmeti kullanmaya devam etmen, değişikliği kabul ettiğin anlamına gelir.',
        ],
      },
      {
        h: '11. Uygulanacak hukuk',
        p: [
          'Bu Koşullar Türkiye Cumhuriyeti hukukuna tabidir; yaşadığın ülkenin emredici tüketici koruma kuralları saklıdır.',
        ],
      },
      { h: '12. İletişim', p: ['{contact}'] },
    ],
  },
};

const PRIVACY = {
  en: {
    title: 'Privacy Policy',
    intro: [
      'This policy explains what data {bot} collects, why, how long it is kept and what you can do about it. It covers the Discord bot, its support server and this website. We do not sell personal data, we do not show ads and we do not use analytics or tracking tools.',
    ],
    sections: [
      {
        h: '1. Data we collect',
        p: ['When you use a command, press a button or interact with the bot in any other way, we store:'],
        list: [
          'Discord profile data: your user ID, username, display name, avatar identifier, the language of your Discord client and the creation date of your account (which is part of every Discord ID).',
          'Game data: your balances and the history of every in-game transaction, inventory, level and experience, statistics, quests, achievements, job, investments, bank deposits and loans, casino rounds and their fairness seeds, lottery tickets, pets, properties, businesses, trades, auctions, referrals, reminders, cooldowns, giveaway and event entries, and your settings (such as language or hiding from leaderboards).',
          "Server data: the server ID, name, icon, preferred language, member count, owner ID, the server's bot settings and the channel IDs it uses; for each user, when they were first and last seen in that server and how many commands they used there.",
          'Logs: which command was used, with its options, in which server, whether it succeeded and how long it took; error reports; and a record of actions taken by our staff.',
          'Moderation and security data: bans and their reasons and evidence, appeals and their text, and automatic anti-abuse flags (for example signs of alternative accounts funnelling rewards).',
          'Support tickets: the category, subject, status and rating of tickets you open in our support server. The conversation itself stays in a Discord thread.',
        ],
      },
      {
        h: '2. Messages',
        p: [
          '{bot} does not use the Message Content intent and does not read or store your messages. Discord only gives the bot the text of messages that mention it or are sent to it by direct message; the bot uses that text to answer your question and does not save it.',
          'In our support server the bot uses the Server Members intent to welcome new members, give them roles and detect raids. Messages in support tickets stay on Discord; staff can export a ticket on request.',
        ],
      },
      {
        h: '3. This website',
        p: [
          'Public pages need no account. Only our staff can sign in to the panel, using Discord OAuth2 with the "identify" scope (ID, username and avatar; no email, no server list). Signing in sets an encrypted session cookie for 12 hours. Choosing a language sets a cookie for one year. We do not use analytics, advertising or third-party tracking cookies.',
          'Public leaderboards on this website and in the bot show your display name and game statistics. You can hide yourself with /settings.',
        ],
      },
      {
        h: '4. Why we use the data',
        list: [
          'to run the game and keep the shared economy consistent (performance of our agreement with you);',
          'to prevent cheating, abuse and fraud and to keep the Service secure (legitimate interest);',
          'to fix bugs and improve the Service (legitimate interest);',
          'to answer support requests and appeals.',
        ],
      },
      {
        h: '5. How long we keep it',
        list: [
          'Command logs and error reports: deleted automatically after 30 days.',
          'Expired cooldowns: deleted automatically.',
          'Your profile and game data: kept while you play. If you ask us to delete your data we do so within 30 days (see section 7).',
          'Server data: kept while the bot is in the server; the server is marked as inactive when the bot is removed.',
          'Moderation records (bans and appeals) and staff action logs: kept as long as needed to enforce bans and protect the Service.',
        ],
      },
      {
        h: '6. Who we share it with',
        p: [
          'We never sell or rent personal data. The bot talks to Discord, which processes data under its own privacy policy. Our servers and database are hosted by a hosting provider in Türkiye, which stores the data on our behalf. We may disclose data if required by law.',
          'Some game data is public by design: leaderboards, the market and public news can show your display name and in-game activity to other players.',
        ],
      },
      {
        h: '7. Your rights',
        p: [
          'You can ask us for a copy of your data, to correct it or to delete it, and you can object to its processing. Open a ticket in our support server or contact us (see below). We will verify that the request comes from the account owner and answer within 30 days. When you ask for deletion we delete or anonymize your profile and game data; we may keep the minimum needed to enforce an active ban and to keep the shared transaction ledger balanced.',
          'If you are in Türkiye you have the rights listed in Article 11 of Law No. 6698 (KVKK); if you are in the EU/EEA or the UK you also have the rights of the GDPR, including the right to complain to your data protection authority.',
        ],
      },
      {
        h: '8. Children',
        p: [
          'The Service is not intended for anyone below the minimum age required by Discord in their country. If you believe a child has given us data, contact us and we will delete it.',
        ],
      },
      {
        h: '9. Security',
        p: [
          'Data is stored in a database that is not reachable from the internet; the website is only served over HTTPS and staff access requires a Discord sign-in and a staff role.',
        ],
      },
      {
        h: '10. Changes',
        p: [
          'We will update this policy when the bot starts collecting new data or uses it differently. The date at the top shows the latest version; important changes are announced in the support server.',
        ],
      },
      { h: '11. Contact', p: ['{contact}'] },
    ],
  },
  tr: {
    title: 'Gizlilik Politikası',
    intro: [
      "Bu politika, {bot}'un hangi verileri neden topladığını, ne kadar sakladığını ve bu konuda neler yapabileceğini açıklar. Discord botunu, destek sunucusunu ve bu web sitesini kapsar. Kişisel verileri satmayız, reklam göstermeyiz, analiz veya takip aracı kullanmayız.",
    ],
    sections: [
      {
        h: '1. Topladığımız veriler',
        p: [
          'Bir komut kullandığında, bir düğmeye bastığında veya botla başka bir şekilde etkileşime geçtiğinde şunları saklarız:',
        ],
        list: [
          'Discord profil verileri: kullanıcı kimliğin (ID), kullanıcı adın, görünen adın, avatar tanımlayıcın, Discord istemcinin dili ve hesabının oluşturulma tarihi (her Discord kimliğinin bir parçasıdır).',
          'Oyun verileri: bakiyelerin ve her oyun içi işlemin geçmişi, envanter, seviye ve deneyim, istatistikler, görevler, başarımlar, meslek, yatırımlar, banka mevduatları ve krediler, kumarhane turları ve adalet tohumları, piyango biletleri, evcil hayvanlar, mülkler, işletmeler, takaslar, açık artırmalar, davetler, hatırlatıcılar, bekleme süreleri, çekiliş ve etkinlik katılımları ile ayarların (dil veya sıralamalarda gizlenme gibi).',
          'Sunucu verileri: sunucu kimliği, adı, simgesi, tercih edilen dili, üye sayısı, sahibinin kimliği, sunucunun bot ayarları ve kullandığı kanal kimlikleri; her kullanıcı için o sunucuda ilk ve son görülme zamanı ve orada kullandığı komut sayısı.',
          'Kayıtlar: hangi komutun hangi seçeneklerle, hangi sunucuda kullanıldığı, başarılı olup olmadığı ve ne kadar sürdüğü; hata raporları; ekibimizin yaptığı işlemlerin kaydı.',
          'Moderasyon ve güvenlik verileri: yasaklar, gerekçeleri ve kanıtları, itirazlar ve metinleri, otomatik kötüye kullanım işaretleri (ör. yan hesaplarla ödül aktarma belirtileri).',
          "Destek talepleri: destek sunucumuzda açtığın taleplerin kategorisi, konusu, durumu ve puanı. Yazışmanın kendisi Discord'daki bir başlıkta kalır.",
        ],
      },
      {
        h: '2. Mesajlar',
        p: [
          "{bot}, Message Content (mesaj içeriği) intent'ini kullanmaz; mesajlarını okumaz ve saklamaz. Discord bota yalnızca onu etiketleyen veya ona özel mesajla gönderilen mesajların metnini verir; bot bu metni sorunu yanıtlamak için kullanır ve kaydetmez.",
          "Destek sunucumuzda bot, yeni üyeleri karşılamak, rol vermek ve baskınları tespit etmek için Server Members (sunucu üyeleri) intent'ini kullanır. Destek taleplerindeki mesajlar Discord'da kalır; ekip istek üzerine bir talebin dökümünü alabilir.",
        ],
      },
      {
        h: '3. Bu web sitesi',
        p: [
          'Herkese açık sayfalar hesap gerektirmez. Panele yalnızca ekibimiz, Discord OAuth2 ile ve yalnızca "identify" kapsamıyla giriş yapabilir (kimlik, kullanıcı adı ve avatar; e-posta veya sunucu listesi alınmaz). Giriş, 12 saat geçerli şifreli bir oturum çerezi oluşturur. Dil seçimi bir yıl geçerli bir çerez oluşturur. Analiz, reklam veya üçüncü taraf takip çerezi kullanmayız.',
          'Bu sitedeki ve bottaki herkese açık sıralamalar görünen adını ve oyun istatistiklerini gösterir. /settings ile kendini gizleyebilirsin.',
        ],
      },
      {
        h: '4. Verileri neden kullanıyoruz',
        list: [
          'oyunu çalıştırmak ve ortak ekonomiyi tutarlı tutmak için (seninle olan sözleşmenin ifası);',
          'hile, kötüye kullanım ve dolandırıcılığı önlemek ve Hizmeti güvende tutmak için (meşru menfaat);',
          'hataları gidermek ve Hizmeti geliştirmek için (meşru menfaat);',
          'destek taleplerini ve itirazları yanıtlamak için.',
        ],
      },
      {
        h: '5. Ne kadar saklıyoruz',
        list: [
          'Komut kayıtları ve hata raporları: 30 gün sonra otomatik olarak silinir.',
          'Süresi dolan bekleme süreleri: otomatik olarak silinir.',
          'Profil ve oyun verilerin: oynadığın sürece saklanır. Silinmesini istersen 30 gün içinde sileriz (bkz. madde 7).',
          'Sunucu verileri: bot sunucuda olduğu sürece saklanır; bot çıkarıldığında sunucu pasif olarak işaretlenir.',
          'Moderasyon kayıtları (yasaklar ve itirazlar) ve ekip işlem kayıtları: yasakları uygulamak ve Hizmeti korumak için gerektiği sürece saklanır.',
        ],
      },
      {
        h: '6. Kimlerle paylaşıyoruz',
        p: [
          "Kişisel verileri asla satmayız veya kiralamayız. Bot, verileri kendi gizlilik politikasına göre işleyen Discord ile iletişim kurar. Sunucularımız ve veritabanımız Türkiye'deki bir barındırma sağlayıcısında bulunur; bu sağlayıcı verileri bizim adımıza saklar. Yasal olarak zorunlu olduğunda verileri açıklayabiliriz.",
          'Bazı oyun verileri doğası gereği herkese açıktır: sıralamalar, pazar ve haberler görünen adını ve oyun içi etkinliğini diğer oyunculara gösterebilir.',
        ],
      },
      {
        h: '7. Hakların',
        p: [
          'Verilerinin bir kopyasını isteyebilir, düzeltilmesini veya silinmesini talep edebilir ve işlenmesine itiraz edebilirsin. Destek sunucumuzda bir talep aç veya bizimle iletişime geç (aşağıya bak). Talebin hesap sahibinden geldiğini doğrular ve 30 gün içinde yanıtlarız. Silme talebinde profil ve oyun verilerini siler veya anonim hale getiririz; yürürlükteki bir yasağı uygulamak ve ortak işlem defterini dengede tutmak için gereken en az veriyi saklayabiliriz.',
          "Türkiye'deysen 6698 sayılı Kişisel Verilerin Korunması Kanunu'nun 11. maddesindeki haklara sahipsin; AB/AEA veya Birleşik Krallık'taysan veri koruma otoritene şikâyet hakkı dahil GDPR'daki haklara da sahipsin.",
        ],
      },
      {
        h: '8. Çocuklar',
        p: [
          'Hizmet, ülkesinde Discord için geçerli asgari yaşın altındaki kişilere yönelik değildir. Bir çocuğun bize veri verdiğini düşünüyorsan bizimle iletişime geç; verileri sileriz.',
        ],
      },
      {
        h: '9. Güvenlik',
        p: [
          'Veriler internetten erişilemeyen bir veritabanında saklanır; web sitesi yalnızca HTTPS üzerinden sunulur ve ekip erişimi Discord girişi ile ekip yetkisi gerektirir.',
        ],
      },
      {
        h: '10. Değişiklikler',
        p: [
          'Bot yeni veriler toplamaya veya verileri farklı kullanmaya başladığında bu politikayı güncelleriz. En güncel sürümün tarihi sayfanın başında yazar; önemli değişiklikler destek sunucusunda duyurulur.',
        ],
      },
      { h: '11. İletişim', p: ['{contact}'] },
    ],
  },
};

const CONTACT = {
  en: {
    support: 'Questions, data requests and appeals: open a ticket in our support server ({support}).',
    email: 'You can also email us at {email}.',
    none: 'Questions, data requests and appeals: open a ticket in our support server.',
  },
  tr: {
    support: 'Sorular, veri talepleri ve itirazlar için destek sunucumuzda bir talep aç ({support}).',
    email: 'Bize {email} adresinden de e-posta gönderebilirsin.',
    none: 'Sorular, veri talepleri ve itirazlar için destek sunucumuzda bir talep aç.',
  },
};

/** Resolved document for a page: placeholders filled, locale falling back to English. */
export function legalDocument(kind, locale, { botName, currencyName, supportInvite, contactEmail }) {
  const lang = locale === 'tr' ? 'tr' : 'en';
  const doc = (kind === 'privacy' ? PRIVACY : TERMS)[lang];
  const c = CONTACT[lang];
  const contact = [
    supportInvite ? c.support.replace('{support}', supportInvite) : c.none,
    contactEmail ? c.email.replace('{email}', contactEmail) : null,
  ]
    .filter(Boolean)
    .join(' ');
  const fill = (text) =>
    text.replaceAll('{bot}', botName).replaceAll('{currency}', currencyName).replaceAll('{contact}', contact);
  return {
    title: doc.title,
    intro: doc.intro.map(fill),
    sections: doc.sections.map((section) => ({
      h: fill(section.h),
      p: section.p?.map(fill),
      list: section.list?.map(fill),
    })),
  };
}
