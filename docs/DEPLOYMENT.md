# Server ပေါ်တင်ခြင်း လမ်းညွှန် (Ubuntu VPS + Docker Compose)

ဤလမ်းညွှန်သည် Ubuntu VPS တစ်လုံးပေါ်တွင် School ERP ကို တင်ရန်ဖြစ်ပါသည်။ Test server နှင့် Production server နှစ်မျိုးလုံးအတွက် အဆင့်များ တူပါသည်။

Stack တွင် ပါဝင်သည်များ (`docker-compose.yml`) —
- **app** — Next.js application
- **db** — PostgreSQL 16 (internet မှ တိုက်ရိုက်ဝင်၍ မရပါ)
- **caddy** — HTTPS certificate ကို အလိုအလျောက် ထုတ်ပေးပြီး port 80/443 ကို ဖွင့်ပါသည်
- **backup** — Asia/Yangon အချိန် နံနက် ၂ နာရီတိုင်း database backup ယူပါသည်
- **tools** — migration၊ admin ဖန်တီးခြင်း စသည့် တစ်ကြိမ်သုံး command များအတွက်

Claude သို့မဟုတ် AI service တစ်ခုခု မလိုပါ။

---

## ၁။ VPS ရွေးချယ်ပုံ
- Ubuntu 24.04 LTS၊ 2 vCPU၊ RAM 4 GB၊ SSD 80 GB
- Region: Singapore (မြန်မာမှ အနီးဆုံး)
- Provider ဥပမာ: DigitalOcean၊ Vultr၊ Hetzner၊ Linode။ မည်သည့် provider မဆို ရပါသည်။ Provider ပြောင်းလိုပါက code ပြန်ရေးရန် မလိုပါ။

## ၂။ Server ကို ပထမဆုံး ပြင်ဆင်ခြင်း
Server သို့ SSH ဖြင့် ဝင်ပါ: `ssh root@SERVER_IP`

```bash
apt update && apt -y upgrade
timedatectl set-timezone Asia/Yangon
adduser erp && usermod -aG sudo erp        # root ကို နေ့စဉ်မသုံးရန် user အသစ်
```

## ၃။ Docker ထည့်သွင်းခြင်း
```bash
curl -fsSL https://get.docker.com | sh
usermod -aG docker erp
```
ထို့နောက် `erp` user ဖြင့် ပြန်ဝင်ပါ: `ssh erp@SERVER_IP`

## ၄။ Firewall
```bash
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw enable
```
Database port (5432) ကို မဖွင့်ပါနှင့်။

## ၅။ Source code ယူခြင်း
```bash
git clone https://github.com/kimkoez/school-erp.git ~/school-erp
cd ~/school-erp
```
Repo သည် private ဖြစ်သောကြောင့် GitHub account ဖြင့် login ဝင်ရပါမည်။ (GitHub Personal Access Token သို့မဟုတ် Deploy key ကို အသုံးပြုပါ။)

## ၆။ Environment variable သတ်မှတ်ခြင်း
```bash
cp .env.production.example .env
nano .env
```
- `DOMAIN` — domain မရှိသေးပါက IP ကို အခမဲ့ hostname အဖြစ် သုံးနိုင်ပါသည်။ ဥပမာ IP `203.0.113.5` ဆိုလျှင် `DOMAIN=203-0-113-5.sslip.io` ဟု ထည့်ပါ။ HTTPS ပါ အလုပ်လုပ်ပါသည်။
- `POSTGRES_PASSWORD` — `openssl rand -hex 24` ဖြင့် ထုတ်ပါ
- `BETTER_AUTH_SECRET` — `openssl rand -hex 32` ဖြင့် ထုတ်ပါ
- Test server ဖြစ်ပါက `APP_ENV=staging` ဟု ထားပါ

`.env` ဖိုင်ကို မည်သူ့ကိုမျှ မပို့ပါနှင့်။ Git ထဲသို့လည်း မထည့်ပါနှင့်။

## ၇–၈။ Database setup နှင့် Migration
```bash
docker compose build
docker compose up -d db
docker compose run --rm tools pnpm db:migrate
docker compose run --rm tools pnpm db:seed:base
```
`db:seed:base` သည် role များ၊ စာရင်းခေါင်းစဉ်များ၊ ငွေပေးချေမှုအမျိုးအစားများ နှင့် အတန်းများကိုသာ ထည့်ပါသည်။ ကျောင်းသား သို့မဟုတ် ငွေစာရင်း မပါပါ။

## ၉။ Object storage (ပြေစာဓာတ်ပုံ upload အပိုင်း ပြီးမှ လိုပါမည်)
Cloudflare R2 တွင် **private** bucket တစ်ခု ဖန်တီးပါ။ ထို bucket အတွက်သာ သုံးနိုင်သော API token ကို ထုတ်ပြီး `S3_*` variable များတွင် ထည့်ပါ။

## ၁၀။ Domain DNS
ကိုယ်ပိုင် domain ရှိလျှင် `A` record ကို `erp.yourschool.com → SERVER_IP` ဟု သတ်မှတ်ပါ။ ထို့နောက် `.env` ထဲရှိ `DOMAIN` ကို ပြောင်းပါ။

## ၁၁။ HTTPS
Caddy သည် Let's Encrypt certificate ကို အလိုအလျောက် ထုတ်ပြီး သက်တမ်းတိုးပေးပါသည်။ ဘာမှ ထပ်လုပ်ရန် မလိုပါ။ (Port 80 နှင့် 443 ဖွင့်ထားရန်သာ လိုပါသည်။)

## ၁၂။ Super Admin ဖန်တီးခြင်း
```bash
docker compose run --rm tools pnpm admin:create --email you@school.com --name "Kim" --role SUPER_ADMIN
```
ယာယီစကားဝှက်ကို တစ်ကြိမ်သာ ပြပါမည်။ ပထမဆုံး login ဝင်ချိန်တွင် ကိုယ်ပိုင်စကားဝှက် ပြောင်းရပါမည်။ ကျန်ဝန်ထမ်းများကို Website ထဲရှိ **ဝန်ထမ်းအကောင့်များ** မှ ထည့်ပါ။

ကျောင်းပိုင်ရှင်အကောင့်တွင် ငွေကြေးကော်လံများ (ကောက်ရမည်/ကောက်ပြီး/ကျန်) မြင်ရန် SCHOOL_OWNER role ထည့်ပါ:
```bash
docker compose run --rm tools pnpm admin:add-role --email you@school.com --role SCHOOL_OWNER
```

ပညာသင်နှစ်၊ ဘဏ္ဍာရေးနှစ်နှင့် ကျောင်းလခဇယား (spec §8) သတ်မှတ်ခြင်း (ရက်စွဲများကို ကျောင်းမှ အတည်ပြုသည့်အတိုင်း ပြင်ပါ):
```bash
docker compose run --rm tools pnpm year:setup --code 2026-2027 --start 2026-06-01 --end 2027-03-31 \
  --fy-code FY2026-27 --fy-start 2026-04-01 --fy-end 2027-03-31 --approver-email you@school.com
```
Approver သည် `fee.schedule.approve` ခွင့်ရှိသူ (ဥပမာ SCHOOL_OWNER) ဖြစ်ရပါမည်။ ထပ် run လျှင် ဘာမှ မပြောင်းပါ။

## ၁၃။ Application စတင်ခြင်း
```bash
docker compose up -d
docker compose ps
```
Browser တွင် `https://DOMAIN` ကို ဖွင့်ပါ။

## ၁၄။ Backup
- `backup` container သည် နေ့စဉ် `./backups/` folder ထဲသို့ backup ယူပြီး ရက် ၃၀ ထက်ဟောင်းသော ဖိုင်များကို ဖျက်ပါသည်။
- လက်ဖြင့် ချက်ချင်း backup ယူရန်: `sh deploy/backup-now.sh`
- **အရေးကြီးချက်** — Server ပျက်လျှင် backup ပါ ပျောက်မည်ဖြစ်သောကြောင့် `backups/` ကို server ပြင်ပ (ဥပမာ R2 bucket သို့မဟုတ် ကွန်ပျူတာ) သို့ ပုံမှန် ကူးထားပါ။ အလိုအလျောက် off-site backup ကို နောက်အဆင့်တွင် ထည့်ပါမည်။

## ၁၅။ စောင့်ကြည့်ခြင်း
```bash
docker compose ps                   # service များ အလုပ်လုပ်နေမှု
docker compose logs -f app          # app log
df -h                               # disk နေရာ
```
အခမဲ့ uptime monitor (ဥပမာ UptimeRobot) တွင် `https://DOMAIN/login` ကို ထည့်ထားပါ။

## ၁၆။ Application update ပြုလုပ်ခြင်း
```bash
cd ~/school-erp
sh deploy/backup-now.sh             # update မလုပ်မီ backup အရင်ယူပါ
git pull
docker compose build
docker compose run --rm tools pnpm db:migrate
docker compose up -d
```

## ၁၇။ Server အသစ်သို့ ပြောင်းရွှေ့ခြင်း
1. Server အဟောင်းတွင် `sh deploy/backup-now.sh` ဖြင့် backup ယူပြီး `.dump` ဖိုင်ကို ကူးယူပါ။
2. Server အသစ်တွင် အဆင့် ၂–၈ ကို လုပ်ပါ။ (`db:seed:base` ကို ကျော်နိုင်ပါသည်။)
3. `.dump` ဖိုင်ကို `backups/` ထဲသို့ ထည့်ပြီး အဆင့် ၁၈ အတိုင်း restore လုပ်ပါ။
4. DNS ကို IP အသစ်သို့ ပြောင်းပါ။

## ၁၈။ Database restore
```bash
sh deploy/restore.sh backups/school_erp_YYYYMMDD_HHMM.dump
```
**သတိပြုရန်** — ဤ command သည် လက်ရှိ database ကို backup ဖြင့် အစားထိုးပါမည်။ ဆက်လုပ်ရန် `RESTORE` ဟု ရိုက်ထည့်ရပါမည်။

---
_Developer မှတ်ချက် (English)_: tested on 2026-12-07 — image build, `compose up`, migrate, base seed, admin create, HTTPS via Caddy (internal CA for localhost), security headers, forced password change through the browser, nightly backup file creation, and `deploy/restore.sh` round-trip. Not yet tested on a real VPS/public domain. Off-site backup copy and S3 storage adapter are not implemented yet.
