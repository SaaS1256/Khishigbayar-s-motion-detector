// Энэ файлыг config.h нэрээр хуулж, өөрийн утгаа бичнэ. config.h нь git-д ордоггүй (.gitignore).
// motioncare_c3.ino нь config.h байвал эндээс уншина, байхгүй бол ino доторх жишээ утгыг ашиглана.
#define WIFI_SSID      "YOUR_WIFI_NAME"       // Wi-Fi нэр (зөвхөн 2.4 GHz)
#define WIFI_PASSWORD  "YOUR_WIFI_PASSWORD"   // Wi-Fi нууц үг

// (Заавал биш) 2 дахь Wi-Fi — жишээ нь ахмад настны утасны hotspot. Хоёуланг нь ээлжлэн оролдоно.
// iPhone: Settings → Personal Hotspot → "Maximize Compatibility" асаана (ESP32 зөвхөн 2.4 GHz).
// Нэрийг утсан дээр харагдаж буйгаар нь яг бичнэ (iPhone-ийн ’ тэмдэг энгийн ' биш байдаг).
// #define WIFI_SSID2     "Ээжийн iPhone"
// #define WIFI_PASSWORD2 "hotspot-nuuts-ug"

// Сервер: IP, ".local" нэр эсвэл https хаяг. https (Vercel) байвал интернэт горим автоматаар асна:
// ESP32 шинж чанараа өөрөө тооцоолж илгээнэ (тайван 10 сек, хөдөлгөөнтэй 2 сек, цохилтод шууд).
#define SERVER_HOSTS   "192.168.1.20", "https://YOUR-APP.vercel.app"

// Vercel → Settings → Environment Variables дахь DEVICE_API_KEY-тэй ижил
// #define DEVICE_KEY     "dev-secret-key"

// Горимыг албадах бол: 1 = үргэлж шинж чанар, 0 = үргэлж түүхий хэмжилт (анхдагч -1 = автомат)
// #define FEATURE_MODE   1
