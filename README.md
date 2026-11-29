# MotionCare — Хүний хөдөлгөөн таних системийн веб самбар

MPU6050 + GPS мэдрэгчтэй ESP32-S3 төхөөрөмж өгөгдлөө Wi-Fi-аар серверт **бодит хугацаанд** дамжуулна.
Сервер ML загвараар хөдөлгөөнийг (суух, зогсох, алхах, гүйх, хэвтэх, уналт) ангилж,
үр дүнг **төхөөрөмж (OLED, buzzer)** болон **веб самбар** хоёуланд нь харуулна.

```
ESP32-S3 (MPU6050 + GPS) ──POST /api/ingest──▶ Next.js сервер ──▶ ML ангилагч (2 сек цонх)
        ▲                                          │                    │
        └──── хариу: { label, confidence, alert } ◀┘                    ▼
                                                  Веб самбар ◀── SSE /api/stream
```

## Ажиллуулах

```bash
npm install
cp .env.example .env.local
npm run dev        # http://localhost:3000
```

Төхөөрөмж холбогдоогүй үед `SIMULATE=true` (анхдагч) горим нь бодит мэдрэгчтэй адил дохио үүсгэж,
самбарыг шууд ажиллуулна (дээд талд **DEMO** гэж харагдана). Бодит төхөөрөмж өгөгдөл илгээж эхлэхэд demo урсгал автоматаар зогсоно.

## Нэвтрэлт (бүртгэл, нууц үг)

Самбарыг зөвхөн бүртгэлтэй гэр бүлийн гишүүд харна. Нэвтрээгүй хүн аль ч хуудсыг нээвэл `/login` руу шилжинэ,
өгөгдлийн API-ууд `401` буцаана. Төхөөрөмжийн `/api/ingest` нэвтрэлт шаардахгүй — `x-device-key`-ээр хамгаалагдана.

1. Серверийг асаагаад **http://localhost:3000/register** нээж анхны бүртгэлээ үүсгэнэ → та **эзэн** (owner) болно.
2. Бусад гишүүдийг нэмэх: `.env.local` (эсвэл Vercel → Environment Variables)-д `INVITE_CODE=<таны код>` бичээд серверийг
   дахин асаана. Гишүүд `/register` хуудсанд тэр кодыг оруулж бүртгүүлнэ. `INVITE_CODE` хоосон бол шинэ бүртгэл хаалттай.
3. Нэвтэрсний дараа 30 хоног хадгалагдана, цэсний **Гарах** товчоор гарна.

| Хамгаалалт | Хэрхэн |
|---|---|
| Нууц үг | scrypt (давс 16 байт, N=16384) — сервер нууц үгийг өөрийг нь хадгалахгүй |
| Сесс | HttpOnly, SameSite=Lax cookie, HMAC-SHA256 гарын үсэгтэй; HTTPS дээр Secure |
| Таах халдлага | Нэг имэйл + IP-ээс 5 удаа буруу → 10 минут түгжинэ |
| Хадгалалт | Локал: `.data/users.json` (git-д орохгүй). Vercel: Upstash Redis `mc:users` |

`AUTH_SECRET` (≥16 тэмдэгт) тохируулаагүй бол локалд `.data/auth-secret`-д автоматаар үүсгэнэ, Vercel дээр Upstash-ийн
token-оос гаргана. Vercel дээр тусад нь `AUTH_SECRET` өгвөл token солигдоход хэрэглэгчид гарахгүй.

## ESP32-C3 төхөөрөмжийг холбох (бодит хугацаанд)

```
ESP32-C3 (MPU9250 50 Hz) ──Wi-Fi, 250 мс тутам POST /api/ingest──▶ Next.js сервер
        ▲   хариу: { label, confidence, alert } → OLED                │ ML ангилал
        └──────────────────────────────────────────────────────────────┤
                                                   Веб самбар ◀── SSE /api/stream (~250 мс)
```

1. **Сервер:** `npm run dev`. Компьютер ба ESP32-C3 нэг Wi-Fi сүлжээнд байх ёстой.
   Компьютерийн IP хаягийг олох: `ipconfig getifaddr en0` (macOS).
2. **Firmware:** `firmware/motioncare_c3/motioncare_c3.ino` — нэг файл, нэмэлт library хэрэггүй (OLED драйвер дотор нь бий).
   Файлын эхэнд байрлах «ТОХИРГОО» хэсэгт Wi-Fi нэр, нууц үг, компьютерийн IP-г бичнэ.
3. **Arduino IDE:** Boards Manager-ээс «esp32 by Espressif Systems» суулгаж, Board = «ESP32C3 Dev Module»,
   «USB CDC On Boot» = Enabled болгоод Upload хийнэ.
4. Serial Monitor (115200) дээр `[WiFi] холбогдлоо` гарч, OLED дээр **LIVE** гэж гарвал
   веб самбар (`http://localhost:3000`) бодит төхөөрөмжийн өгөгдлийг шууд харуулна (DEMO тэмдэг алга болно).

**Веб дээр шууд (хоцролтгүй) харах:** ESP32 өөрөө `ws://<ESP32-ийн IP>:81` WebSocket сервер нээж, хэмжилт бүрийг (50 Hz) хөтөч рүү шууд илгээнэ
(сервероор дамжихгүй). ESP32 IP-гээ серверт мэдэгддэг тул веб автоматаар холбогдоно; эсвэл «Мэдрэгчийн дохио» картын «IP өөрчлөх»-өөр гараар оруулна
(IP нь Serial Monitor дээр `[WiFi] холбогдлоо: IP ...` гэж гарна). Компьютер ба ESP32 нэг Wi-Fi-д байх ёстой. ML ангилал сервер дээр хэвээр.

Төхөөрөмжгүйгээр турших: `node scripts/fake-device.mjs` — ESP32-C3-ийг дуурайж өгөгдөл илгээнэ.

**Анхаар:** Одоогийн baseline ангилагч мэдрэгчийг бүсэлхийд зүүсэн гэж тооцсон. Бугуйд зүүхэд тэнхлэгийн чиглэл өөр тул
бодит өгөгдөл цуглуулж `ml/train.py`-аар загвар сургах хэрэгтэй.

## Ижил Wi-Fi-д байгаа бүх төхөөрөмжөөс нээх (локал)

`npm run dev` нь бүх сүлжээний интерфейс дээр (`-H 0.0.0.0`) ажиллана. Утас, таблет, өөр компьютерээс
`http://<компьютерийн IP>:3000` эсвэл `http://Gankhulugs-MacBook-Air.local:3000` гэж нээнэ.
`next.config.ts`-ийн `allowedDevOrigins` нь 10.x / 192.168.x / 172.x болон `*.local` хаягийг зөвшөөрсөн.
macOS дээр «Firewall» асаалттай бол `node`-д ирэх холболтыг зөвшөөрнө үү.

## Deploy (Vercel) — утасны hotspot-оор хаанаас ч хянах

Зорилго: ахмад настан утасныхаа hotspot-ийг асаахад төхөөрөмж интернэтэд холбогдож, өөр газар байгаа
асран хамгаалагч вэбээс шууд харна. Компьютер, VS Code, Python (uvicorn) ажиллуулах шаардлагагүй.

**Random Forest сервер дотроо ажиллана.** `ml/models/model.pkl`-ийн 300 модыг `ml/export_model.py` нь
`lib/server/rf-model.json` болгодог (`train2.py` сургалтын төгсгөлд автоматаар дуудна). `lib/server/forest.ts` нь
scikit-learn-тэй ижил дүрмээр ажиллана. Ижил цонхон дээр Python-тэй ижил ангилал гарч байгааг
`ml/data`-ийн бүх CSV дээр (9011 цонх) шалгасан — 100% ижил:

```bash
cd ml && python check_parity.py && cd .. && npx tsx scripts/check-parity.ts
```

**ESP32 шинж чанараа өөрөө тооцоолно (интернэт горим).** `SERVER_HOSTS`-д `https://` хаяг байвал firmware
50 Hz түүхий хэмжилтийн оронд 1 сек тутам 1.2 сек цонхны 45 шинж чанарыг (`firmware/motioncare_c3/mc_features.h`,
Python-тэй ижил) тооцоолж багцлан илгээнэ: тайван үед 10 сек, хөдөлгөөнтэй үед 2 сек тутам, ≥2 g цохилт
мэдэрмэгц шууд (цохилтыг төвд нь байрлуулсан нэмэлт 3 цонхтой). Сервер мөн л Random Forest-оор ангилж,
тогтворжуулалт ба уналтын баталгаажуулалт хуучнаараа.

| | Түүхий хэмжилт (0.5 сек тутам) | Шинж чанар (энэ горим) |
|---|---|---|
| Мобайл дата | ~10 GB/сар | ~1 GB/сар |
| Vercel дуудлага (24/7, өдрийн 80% тайван) | ~5.2 сая/сар | ~0.5 сая/сар |

Хуучин 100 мс-ийн горимтой харьцуулсан симуляц (`ml/data`, бодит pipeline): ангилал 99.1% ижил,
9/9 уналт илэрсэн, хэвийн хөдөлгөөнд худал уналт 0. Firmware-ийн шинж чанарыг компьютер дээр шалгах:
`firmware/motioncare_c3/test/features_test.cpp` (заавар файлын эхэнд).

**Тохируулах алхам:**

1. Кодоо GitHub руу push хийнэ (`lib/server/rf-model.json` орсон байх ёстой) → [vercel.com/new](https://vercel.com/new) → репогоо Import.
2. Project → **Storage** → **Upstash for Redis** (Marketplace) → Create → Connect project.
   Бүс (region) нь Tokyo/Seoul орчим байвал хурдан (функцийн бүс `vercel.json`-д `icn1` = Сөүл).
3. Project → Settings → **Environment Variables**: `DEVICE_API_KEY=<нууц үг>` нэмээд **Redeploy**.
4. Firmware-ийн `config.h`:
   - `SERVER_HOSTS`-д `"https://<app>.vercel.app"`, `DEVICE_KEY`-г 3-р алхмын нууц үгтэй ижил.
   - `WIFI_SSID2` / `WIFI_PASSWORD2`-д ахмад настны утасны hotspot (гэрийн Wi-Fi-тай ээлжлэн оролдоно).
     iPhone: «Maximize Compatibility» асаана (ESP32 зөвхөн 2.4 GHz).
   Upload хийгээд Serial Monitor дээр `[NET] интернэт горим` гэж гарна.

Хязгаар (үнэгүй багц): Vercel Hobby 1M дуудлага/сар, Upstash 500K команд/сар (ingest бүр ~2 команд + вэб 0.5 сек тутам 1).
24/7 ажиллахад Upstash-ийн үнэгүй квотоос жаахан хэтэрнэ → pay-as-you-go ($0.2 / 100K команд, сард ~$1).
Мэдрэгчийн дохио (график) интернэтээр: хэн нэгэн самбар нээж байх үед сервер төхөөрөмжид `"live":true` гэж хариулна →
ESP32 1 сек тутам илгээж, шинж чанартай хамт түүхий дохиог 25 Hz-ээр (6 × int16, ~0.4 КБ/сек) нэмж явуулна.
Самбар хаалттай үед дохио илгээхгүй (мобайл дата хэмнэнэ). 50 Hz «осциллограф» (WebSocket) зөвхөн ижил Wi-Fi дээр локал серверээр.

## Хуудсууд

| Хуудас | Агуулга |
|---|---|
| `/` Хураангуй | Одоогийн хөдөлгөөн, итгэлцэл, мэдрэгчийн 6 тэнхлэгийн түүхий дохио (50 Hz, шууд осциллограф), ML магадлал, өдрийн идэвхийн цагираг, түүх, GPS байршил, анхааруулга, төхөөрөмжийн төлөв |
| `/history` Түүх | Цаг тутмын хуваарилалт, ангилал тус бүрийн нийт хугацаа, шүүлтүүртэй бүртгэл |
| `/device` Төхөөрөмж | OLED-ийн харагдах байдал, өгөгдлийн урсгал, API баримт бичиг |
| `/login` · `/register` | Нэвтрэх · бүртгүүлэх (нэвтрээгүй үед бусад хуудас энд шилжүүлнэ) |

## API

| Метод | Зам | Тайлбар |
|---|---|---|
| `POST` | `/api/ingest` | Төхөөрөмж → сервер. Толгой `x-device-key`. Хариуд ангиллын үр дүн (OLED-д) ба самбар нээлттэй бол `live: true` |
| `GET` | `/api/snapshot?device=<id>&compact=1` | Сүүлийн үр дүн (төхөөрөмж татаж авах) |
| `GET` | `/api/snapshot` | Веб самбарын бүрэн төлөв |
| `GET` | `/api/stream` | Server-Sent Events — секунд тутам шинэчлэл |
| `GET` | `/api/history` | Өнөөдрийн цаг тутмын хуваарилалт ба бүртгэл |
| `POST` | `/api/auth/register` | Бүртгүүлэх `{name, email, password, invite?}` |
| `POST` | `/api/auth/login` · `/api/auth/logout` | Нэвтрэх `{email, password}` · гарах |
| `GET` | `/api/auth/me` · `/api/auth/status` | Одоогийн хэрэглэгч · бүртгэл нээлттэй эсэх |

`/api/ingest`, `/api/auth/*`-аас бусад API-д нэвтэрсэн cookie хэрэгтэй (`/api/snapshot?compact=1` нь `x-device-key`-тэй бол зөвшөөрнө).

Жишээ хүсэлт ба хариу `/device` хуудсанд бий.

## Бүтэц

```
app/                    Next.js App Router (хуудсууд + API route)
components/             UI (карт, график, дүрс)
lib/types.ts            Төхөөрөмж ↔ сервер ↔ веб хоорондын өгөгдлийн гэрээ
lib/server/pipeline.ts  ingest → хадгалах → ангилах → анхааруулга → SSE
lib/server/classifier.ts Classifier: ForestClassifier (анхдагч) + RemoteClassifier (ML_MODE=python) + baseline
lib/server/forest.ts    Random Forest (rf-model.json) — scikit-learn-тэй ижил predict_proba
lib/server/features.ts  45 шинж чанар — ml/features.py-тэй ижил (NumPy float32 дараалал)
lib/server/store.ts     Repository интерфейс: одоо санах ойд (in-memory)
lib/server/simulator.ts Demo өгөгдөл үүсгэгч
firmware/motioncare_c3/ ESP32-C3 Arduino код (MPU9250, OLED, Wi-Fi → /api/ingest; mc_features.h — интернэт горим)
scripts/fake-device.mjs Төхөөрөмж дуурайгч (тест)
ml/                     Python: шинж чанар, сургалт (train2.py), загвар экспорт (export_model.py), шалгалт (check_parity.py)
```

## Өргөжүүлэх зам

1. **ML загвар** — `ml/data/*.csv`-д шошготой өгөгдөл цуглуулж `python ml/train2.py` → `lib/server/rf-model.json` автоматаар шинэчлэгдэнэ.
   Сервер үүнийг шууд ашиглана (uvicorn хэрэггүй). Python үйлчилгээгээр ажиллуулах бол `.env.local`-д `ML_MODE=python`.
2. **Өгөгдлийн сан** — `lib/server/store.ts` дахь `Repository` интерфейсийг PostgreSQL/TimescaleDB (Prisma, Drizzle)
   эсвэл MongoDB-гоор хэрэгжүүлж `getRepository()`-г солино. Бусад код өөрчлөгдөхгүй.
3. **Бодит хугацааны дамжуулалт** — HTTP-ийн оронд MQTT эсвэл WebSocket ашиглахдаа зөвхөн `ingest()` функцийг дуудна.
4. **Нэвтрэлт ба олон хэрэглэгч** — NextAuth/Clerk, төхөөрөмж ↔ хэрэглэгч ↔ асран хамгаалагчийн холбоос.
5. **Мэдэгдэл** — `pipeline.ts`-ийн уналтын хэсгээс Telegram / SMS / Push мэдэгдэл илгээх.

## Tech stack

Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS 4 · Server-Sent Events · (ML) Python, scikit-learn, FastAPI
