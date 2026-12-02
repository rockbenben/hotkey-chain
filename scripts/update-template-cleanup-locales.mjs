import fs from "node:fs";
import path from "node:path";

const LOCALES_DIR = "extension/_locales";
const locales = fs.readdirSync(LOCALES_DIR);

const REMOVE_KEYS = [
  "tmpl_aiSummarize",
  "tmpl_aiSummarize_desc",
  "tmpl_readAloud",
  "tmpl_readAloud_desc",
  "tmpl_copyMarkdown",
  "tmpl_copyMarkdown_desc",
  "tmpl_sidePanelCompanion",
  "tmpl_sidePanelCompanion_desc",
  "tmpl_focusKeepAwake",
  "tmpl_focusKeepAwake_desc",
  "defaultChain_aiKnowledge_note",
];

const UPDATES = {
  tmpl_bilingualSplit_desc: {
    en: "Open a translated copy of the current page and move the active tab to a new window for side-by-side reading",
    zh_CN: "打开当前网页的翻译版本并将页面拆出至独立新窗口，方便中英文对照阅读",
    zh_TW: "開啟目前網頁的翻譯版本並將頁面拆出至獨立新視窗，方便中英文對照閱讀",
    ja: "現在のページを翻訳版で開き、比較しやすいよう別ウィンドウに分離して見比べられます",
    ko: "현재 페이지의 번역본을 열고 나란히 비교할 수 있도록 새 창으로 분리합니다",
    es: "Abre una copia traducida de la página actual y separa la pestaña en una ventana nueva para leer en paralelo",
    fr: "Ouvre une version traduite de la page actuelle et la sépare dans une nouvelle fenêtre pour une lecture côte à côte",
    de: "Öffnet eine übersetzte Version der aktuellen Seite und verschiebt den Tab zum Parallel-Lesen in ein neues Fenster",
    pt_BR: "Abra uma versão traduzida da página atual e separe-a em uma nova janela para leitura lado a lado",
    ru: "Открывает перевод текущей страницы и выносит вкладку в новое окно для удобного параллельного чтения",
    it: "Apre una copia tradotta della pagina corrente e sposta la scheda in una nuova finestra per la lettura affiancata",
    ar: "افتح نسخة مترجمة من الصفحة الحالية وانقل علامة التبويب إلى نافذة مستقلة للقراءة المتقابلة",
    hi: "वर्तमान पेज का अनुवादित संस्करण खोलें और साथ-साथ पढ़ने के लिए एक नई विंडो में अलग करें",
    id: "Buka versi terjemahan halaman saat ini lalu pisahkan ke jendela baru untuk dibaca berdampingan",
    tr: "Geçerli sayfanın çevrilmiş kopyasını açın ve yan yana okuma için sekmeyi yeni bir pencereye taşıyın",
    vi: "Mở bản dịch của trang hiện tại và tách sang cửa sổ mới để dễ dàng đọc đối chiếu song song",
    th: "เปิดหน้าเว็บเวอร์ชันแปลภาษาและแยกไปยังหน้าต่างใหม่เพื่ออ่านเทียบเคียงกันได้สะดวก",
    pl: "Otwórz przetłumaczoną wersję bieżącej strony i przenieś kartę do nowego okna, aby czytać obok siebie",
  },
  tmpl_aiExplain_desc: {
    en: "Select any text to get an instant on-device AI explanation copied to your clipboard",
    zh_CN: "选中网页段落，呼叫端侧 AI 进行深度答疑解析并自动复制到剪贴板",
    zh_TW: "選取網頁段落，呼叫端側 AI 進行深度答疑解析並自動複製到剪貼簿",
    ja: "選択したテキストをオンデバイス AI で解説し、結果をクリップボードに自動コピーします",
    ko: "선택한 텍스트를 온디바이스 AI로 심층 해설하고 클립보드에 자동 복사합니다",
    es: "Selecciona cualquier texto para obtener una explicación instantánea con IA local copiada al portapapeles",
    fr: "Sélectionnez un passage pour obtenir une explication IA locale copiée dans le presse-papiers",
    de: "Text markieren, von der lokalen KI erklären lassen und das Ergebnis automatisch in die Zwischenablage kopieren",
    pt_BR: "Selecione qualquer trecho para obter uma explicação da IA local copiada para a área de transferência",
    ru: "Выделите текст, чтобы получить подробное объяснение от локального ИИ с автокопированием в буфер обмена",
    it: "Seleziona un testo per ottenere una spiegazione IA locale copiata negli appunti",
    ar: "حدّد أي نص للحصول على شرح فوري بالذكاء الاصطناعي على الجهاز ونسخه تلقائيًا إلى الحافظة",
    hi: "कोई भी टेक्स्ट चुनें और डिवाइस-स्तरीय AI से तुरंत व्याख्या प्राप्त कर क्लिपबोर्ड पर कॉपी करें",
    id: "Pilih teks apa saja untuk mendapatkan penjelasan AI lokal yang otomatis disalin ke papan klip",
    tr: "Herhangi bir metni seçin; cihaz içi yapay zeka ile açıklansın ve otomatik olarak panoya kopyalansın",
    vi: "Chọn đoạn văn bản để AI trên thiết bị giải thích chi tiết và tự động sao chép vào khay nhớ tạm",
    th: "เลือกข้อความที่ต้องการให้ AI บนอุปกรณ์อธิบายเชิงลึกและคัดลอกลงคลิปบอร์ดอัตโนมัติ",
    pl: "Zaznacz tekst, aby lokalna AI go wyjaśniła i automatycznie skopiowała wynik do schowka",
  },
  tmpl_wrapUp_desc: {
    en: "Bookmark all tabs in the current window, mute all audio, and minimize the window when wrapping up",
    zh_CN: "将当前窗口全部标签页保存为书签防丢失，静音所有声音并最小化窗口准备下班",
    zh_TW: "將目前視窗所有標籤頁儲存為書籤防遺失，靜音所有聲音並最小化視窗準備下班",
    ja: "現在のウィンドウの全タブをブックマークに保存し、全タブをミュートしてウィンドウを最小化します",
    ko: "현재 창의 모든 탭을 북마크로 저장하고, 모든 소리를 음소거한 뒤 창을 최소화합니다",
    es: "Guarda todas las pestañas de la ventana actual en marcadores, silencia el audio y minimiza la ventana al terminar",
    fr: "Enregistre tous les onglets de la fenêtre en favoris, coupe tout le son et réduit la fenêtre en fin de journée",
    de: "Speichert alle Tabs des Fensters als Lesezeichen, schaltet alle Tabs stumm und minimiert das Fenster zum Feierabend",
    pt_BR: "Salve todas as guias da janela nos favoritos, silencie todo o áudio e minimize a janela ao encerrar o expediente",
    ru: "Сохранить все вкладки окна в закладки, отключить весь звук и свернуть окно в конце рабочего дня",
    it: "Salva nei segnalibri tutte le schede della finestra, silenzia l'audio e riduci a icona a fine giornata",
    ar: "احفظ جميع علامات تبويب النافذة الحالية في الإشارات المرجعية، واكتم الصوت كله، وصغّر النافذة عند إنهاء العمل",
    hi: "मौजूदा विंडो के सभी टैब बुकमार्क करें, सारा ऑडियो म्यूट करें और काम समाप्त होने पर विंडो मिनिमाइज़ करें",
    id: "Markahi semua tab di jendela saat ini, bisukan semua suara, lalu minimalkan jendela saat selesai bekerja",
    tr: "Mevcut penceredeki tüm sekmeleri yer imlerine ekleyin, tüm sesi kapatın ve işi bitirirken pencereyi küçültün",
    vi: "Đánh dấu tất cả thẻ trong cửa sổ hiện tại, tắt toàn bộ âm thanh và thu nhỏ cửa sổ khi tan làm",
    th: "บุ๊กมาร์กแท็บทั้งหมดในหน้าต่างปัจจุบัน ปิดเสียงทั้งหมด และย่อหน้าต่างลงเมื่อเลิกงาน",
    pl: "Dodaj wszystkie karty z bieżącego okna do zakładek, wycisz dźwięk i zminimalizuj okno na koniec pracy",
  },
};

for (const locale of locales) {
  const filePath = path.join(LOCALES_DIR, locale, "messages.json");
  const json = JSON.parse(fs.readFileSync(filePath, "utf8"));
  for (const key of REMOVE_KEYS) {
    delete json[key];
  }
  for (const [key, map] of Object.entries(UPDATES)) {
    const val = map[locale] || map.en;
    json[key] = { message: val };
  }
  fs.writeFileSync(filePath, `${JSON.stringify(json, null, 2)}\n`, "utf8");
}

console.log(`Updated ${locales.length} locales: removed ${REMOVE_KEYS.length} keys, updated ${Object.keys(UPDATES).length} keys.`);
