#!/usr/bin/env node
// Update all 18 locale packs so options.html is clearly presented as the main
// chain manager rather than a settings-only page.

import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const localesDir = join(root, "extension", "_locales");

const TRANSLATIONS = {
  en: {
    openManager: "Manage chains",
    sidepanel_manage: "Manage",
    sidepanel_newChain: "New",
    appTitle: "Hotkey Chain — Manage Chains",
    action_defaultTitle: "Hotkey Chain - Run or manage chains",
    settings_actionClick_options: "Open chain manager",
    actionName_open_options_page: "Open Hotkey Chain manager",
    helpPurpose_open_options_page: "Open the Hotkey Chain manager page.",
  },
  zh_CN: {
    openManager: "管理动作链",
    sidepanel_manage: "管理",
    sidepanel_newChain: "新建",
    appTitle: "Hotkey Chain — 管理动作链",
    action_defaultTitle: "Hotkey Chain - 运行或管理动作链",
    settings_actionClick_options: "打开管理主页",
    actionName_open_options_page: "打开 Hotkey Chain 主页",
    helpPurpose_open_options_page: "打开 Hotkey Chain 动作链管理主页。",
  },
  zh_TW: {
    openManager: "管理動作鏈",
    sidepanel_manage: "管理",
    sidepanel_newChain: "新增",
    appTitle: "Hotkey Chain — 管理動作鏈",
    action_defaultTitle: "Hotkey Chain - 執行或管理動作鏈",
    settings_actionClick_options: "開啟管理主頁",
    actionName_open_options_page: "開啟 Hotkey Chain 主頁",
    helpPurpose_open_options_page: "開啟 Hotkey Chain 動作鏈管理主頁。",
  },
  ja: {
    openManager: "チェーンを管理",
    sidepanel_manage: "管理",
    sidepanel_newChain: "新規",
    appTitle: "Hotkey Chain — チェーン管理",
    action_defaultTitle: "Hotkey Chain - チェーンを実行・管理",
    settings_actionClick_options: "チェーン管理画面を開く",
    actionName_open_options_page: "Hotkey Chain 管理画面を開く",
    helpPurpose_open_options_page: "Hotkey Chain のチェーン管理ページを開きます。",
  },
  ko: {
    openManager: "동작 체인 관리",
    sidepanel_manage: "관리",
    sidepanel_newChain: "새 체인",
    appTitle: "Hotkey Chain — 동작 체인 관리",
    action_defaultTitle: "Hotkey Chain - 동작 체인 실행 또는 관리",
    settings_actionClick_options: "체인 관리 화면 열기",
    actionName_open_options_page: "Hotkey Chain 관리 화면 열기",
    helpPurpose_open_options_page: "Hotkey Chain 동작 체인 관리 페이지를 엽니다.",
  },
  de: {
    openManager: "Ketten verwalten",
    sidepanel_manage: "Verwalten",
    sidepanel_newChain: "Neu",
    appTitle: "Hotkey Chain — Ketten verwalten",
    action_defaultTitle: "Hotkey Chain - Ketten ausführen oder verwalten",
    settings_actionClick_options: "Kettenverwaltung öffnen",
    actionName_open_options_page: "Hotkey Chain-Verwaltung öffnen",
    helpPurpose_open_options_page: "Öffnet die Hotkey Chain-Verwaltungsseite.",
  },
  fr: {
    openManager: "Gérer les chaînes",
    sidepanel_manage: "Gérer",
    sidepanel_newChain: "Nouveau",
    appTitle: "Hotkey Chain — Gérer les chaînes",
    action_defaultTitle: "Hotkey Chain - Exécuter ou gérer vos chaînes",
    settings_actionClick_options: "Ouvrir le gestionnaire",
    actionName_open_options_page: "Ouvrir le gestionnaire Hotkey Chain",
    helpPurpose_open_options_page: "Ouvre la page de gestion des chaînes Hotkey Chain.",
  },
  es: {
    openManager: "Gestionar cadenas",
    sidepanel_manage: "Gestionar",
    sidepanel_newChain: "Nueva",
    appTitle: "Hotkey Chain — Gestionar cadenas",
    action_defaultTitle: "Hotkey Chain - Ejecutar o gestionar cadenas",
    settings_actionClick_options: "Abrir gestor de cadenas",
    actionName_open_options_page: "Abrir gestor de Hotkey Chain",
    helpPurpose_open_options_page: "Abre la página principal de gestión de Hotkey Chain.",
  },
  pt_BR: {
    openManager: "Gerenciar cadeias",
    sidepanel_manage: "Gerenciar",
    sidepanel_newChain: "Nova",
    appTitle: "Hotkey Chain — Gerenciar cadeias",
    action_defaultTitle: "Hotkey Chain - Executar ou gerenciar cadeias",
    settings_actionClick_options: "Abrir gerenciador de cadeias",
    actionName_open_options_page: "Abrir gerenciador do Hotkey Chain",
    helpPurpose_open_options_page: "Abre a página principal de gerenciamento do Hotkey Chain.",
  },
  ru: {
    openManager: "Управление цепочками",
    sidepanel_manage: "Управление",
    sidepanel_newChain: "Создать",
    appTitle: "Hotkey Chain — Управление цепочками",
    action_defaultTitle: "Hotkey Chain — запуск и управление цепочками",
    settings_actionClick_options: "Открыть менеджер цепочек",
    actionName_open_options_page: "Открыть менеджер Hotkey Chain",
    helpPurpose_open_options_page: "Открывает главную страницу управления цепочками Hotkey Chain.",
  },
  it: {
    openManager: "Gestisci catene",
    sidepanel_manage: "Gestisci",
    sidepanel_newChain: "Nuova",
    appTitle: "Hotkey Chain — Gestisci catene",
    action_defaultTitle: "Hotkey Chain - Esegui o gestisci le catene",
    settings_actionClick_options: "Apri gestione catene",
    actionName_open_options_page: "Apri gestione Hotkey Chain",
    helpPurpose_open_options_page: "Apre la pagina di gestione delle catene di Hotkey Chain.",
  },
  ar: {
    openManager: "إدارة سلاسل الإجراءات",
    sidepanel_manage: "إدارة",
    sidepanel_newChain: "جديد",
    appTitle: "Hotkey Chain — إدارة سلاسل الإجراءات",
    action_defaultTitle: "Hotkey Chain - تشغيل أو إدارة سلاسل الإجراءات",
    settings_actionClick_options: "فتح صفحة إدارة السلاسل",
    actionName_open_options_page: "فتح صفحة إدارة Hotkey Chain",
    helpPurpose_open_options_page: "يفتح الصفحة الرئيسية لإدارة سلاسل Hotkey Chain.",
  },
  hi: {
    openManager: "चेन प्रबंधित करें",
    sidepanel_manage: "प्रबंधन",
    sidepanel_newChain: "नया",
    appTitle: "Hotkey Chain — चेन प्रबंधन",
    action_defaultTitle: "Hotkey Chain - चेन चलाएं या प्रबंधित करें",
    settings_actionClick_options: "चेन प्रबंधक खोलें",
    actionName_open_options_page: "Hotkey Chain प्रबंधक खोलें",
    helpPurpose_open_options_page: "Hotkey Chain का मुख्य चेन प्रबंधन पृष्ठ खोलें।",
  },
  id: {
    openManager: "Kelola rantai",
    sidepanel_manage: "Kelola",
    sidepanel_newChain: "Baru",
    appTitle: "Hotkey Chain — Kelola Rantai",
    action_defaultTitle: "Hotkey Chain - Jalankan atau kelola rantai",
    settings_actionClick_options: "Buka pengelola rantai",
    actionName_open_options_page: "Buka pengelola Hotkey Chain",
    helpPurpose_open_options_page: "Buka halaman utama pengelolaan rantai Hotkey Chain.",
  },
  th: {
    openManager: "จัดการชุดการกระทำ",
    sidepanel_manage: "จัดการ",
    sidepanel_newChain: "สร้าง",
    appTitle: "Hotkey Chain — จัดการชุดการกระทำ",
    action_defaultTitle: "Hotkey Chain - เรียกใช้หรือจัดการชุดการกระทำ",
    settings_actionClick_options: "เปิดหน้าจัดการชุดการกระทำ",
    actionName_open_options_page: "เปิดหน้าจัดการ Hotkey Chain",
    helpPurpose_open_options_page: "เปิดหน้าหลักสำหรับจัดการชุดการกระทำของ Hotkey Chain",
  },
  tr: {
    openManager: "Zincirleri yönet",
    sidepanel_manage: "Yönet",
    sidepanel_newChain: "Yeni",
    appTitle: "Hotkey Chain — Zincir Yönetimi",
    action_defaultTitle: "Hotkey Chain - Zincirleri çalıştır veya yönet",
    settings_actionClick_options: "Zincir yöneticisini aç",
    actionName_open_options_page: "Hotkey Chain yöneticisini aç",
    helpPurpose_open_options_page: "Hotkey Chain ana zincir yönetimi sayfasını açar.",
  },
  vi: {
    openManager: "Quản lý chuỗi",
    sidepanel_manage: "Quản lý",
    sidepanel_newChain: "Mới",
    appTitle: "Hotkey Chain — Quản lý chuỗi",
    action_defaultTitle: "Hotkey Chain - Chạy hoặc quản lý chuỗi",
    settings_actionClick_options: "Mở trang quản lý chuỗi",
    actionName_open_options_page: "Mở trang quản lý Hotkey Chain",
    helpPurpose_open_options_page: "Mở trang chính quản lý chuỗi hành động của Hotkey Chain.",
  },
  pl: {
    openManager: "Zarządzaj łańcuchami",
    sidepanel_manage: "Zarządzaj",
    sidepanel_newChain: "Nowy",
    appTitle: "Hotkey Chain — Zarządzaj łańcuchami",
    action_defaultTitle: "Hotkey Chain - Uruchamiaj lub zarządzaj łańcuchami",
    settings_actionClick_options: "Otwórz menedżer łańcuchów",
    actionName_open_options_page: "Otwórz menedżer Hotkey Chain",
    helpPurpose_open_options_page: "Otwiera główną stronę zarządzania łańcuchami Hotkey Chain.",
  },
};

const parsed = new Map();
for (const locale of Object.keys(TRANSLATIONS)) {
  const file = join(localesDir, locale, "messages.json");
  parsed.set(locale, { file, data: JSON.parse(readFileSync(file, "utf8")) });
}

for (const [locale, entries] of Object.entries(TRANSLATIONS)) {
  const { file, data } = parsed.get(locale);
  for (const [key, message] of Object.entries(entries)) {
    data[key] = { message };
  }
  writeFileSync(file, JSON.stringify(data, null, 2) + "\n", "utf8");
}

console.log(`Updated ${Object.keys(TRANSLATIONS).length} locale packs.`);
