# Messenger production-ում՝ Google Cloud KMS + Oracle Cloud (MA-DEC-025)

Ինչպես է աշխատում.

```
Browser ──► meduzellar.vercel.app ──/api/v1/messenger/* ──► (Next proxy, գաղտնաբառով) ──► Oracle VM (Caddy → API)
Browser ──────────── wss://<CHAT_DOMAIN>/api/v1/messenger/socket ─────────────────────────► Oracle VM
Մնացած API-ն (identity, marketplace) մնում է Vercel-ում։ Oracle-ի API-ն նույն DB-ն և Redis-ն է օգտագործում։
```

## 1. Google Cloud KMS (մեկ անգամ)

1. https://console.cloud.google.com → նոր project, օր. `meduzellar-prod`։ Միացրու **Billing** (քարտ է պահանջվում, բայց մեր ծավալով արժեքը ~$0.06/ամիս)։
2. **APIs & Services → Enable APIs → Cloud Key Management Service (KMS) API**։
3. **Security → Key Management → Create key ring** (`meduzellar`, region `europe-west3`), ապա **Create key**՝ `messenger-kek`, Purpose = **Symmetric encrypt/decrypt**, rotation՝ ըստ ցանկության։
4. **IAM → Service Accounts → Create** (`messenger`), role ՉԵՍ տալիս project-ի վրա։ Բանալու էջում (**Permissions → Grant access**) տուր այդ service account-ին միայն **Cloud KMS CryptoKey Encrypter/Decrypter**։
5. Service account → **Keys → Add key → JSON**։ Ներբեռնվում է ֆայլ. պահիր անվտանգ (git-ից դուրս)։
6. Ստեղծիր KEK-ը (քո համակարգչից).
   ```
   pnpm --filter @meduzellar/api build
   MESSENGER_KMS_KEY=projects/<PROJECT>/locations/europe-west3/keyRings/meduzellar/cryptoKeys/messenger-kek \
   MESSENGER_KEK_ID=gcp-1 node apps/api/scripts/messenger-kek.mjs path/to/service-account.json
   ```
   Կտպի `MESSENGER_KEK_ID=…` և `MESSENGER_KEK_WRAPPED=…`։ **Պահիր երկուսն էլ**։ Wrapped արժեքը կորցնելը կամ KMS բանալին ջնջելը կդարձնի պահված message-ները անընթեռնելի։

## 2. Oracle Cloud VM

1. https://cloud.oracle.com → Always Free հաշիվ → **Compute → Create instance**՝ Ubuntu 22.04, shape **VM.Standard.A1.Flex** (1–2 OCPU, 6–12 GB, Always Free), քո SSH public key։
2. **Networking → VCN → Security List**-ում բաց արա ingress **TCP 80** և **443** (0.0.0.0/0)։
3. VM-ում (`ssh ubuntu@<IP>`).
   ```
   sudo iptables -I INPUT -p tcp --dport 80 -j ACCEPT
   sudo iptables -I INPUT -p tcp --dport 443 -j ACCEPT
   sudo apt-get update && sudo apt-get install -y docker.io docker-compose-v2 git netfilter-persistent
   sudo netfilter-persistent save
   sudo usermod -aG docker $USER   # դուրս արի ու նորից մտիր
   ```
4. Domain. Ամենապարզը՝ անվճար `sslip.io`. IP `1.2.3.4`-ի համար `CHAT_DOMAIN=1-2-3-4.sslip.io` (Caddy-ն ինքն է ստանում HTTPS certificate)։
5. Կոդը.
   ```
   git clone https://github.com/Manvel-Lambaryan/Meduzellar.com.git && cd Meduzellar.com/deploy/messenger
   cp messenger.env.example messenger.env && chmod 600 messenger.env && nano messenger.env
   ```
   Լրացրու բոլոր դատարկ արժեքները (Vercel-ի production env-ից նույնը, `MDZ_DATABASE_MESSENGER_URL`-ը՝ `.local/database/production.env`-ից, KMS-ի երեք արժեքը՝ քայլ 1-ից, `MESSENGER_GCP_CREDENTIALS=$(base64 -w0 service-account.json)`)։
6. Մեկնարկ.
   ```
   export CHAT_DOMAIN=1-2-3-4.sslip.io
   docker compose up -d --build
   docker compose logs -f api     # պետք է չլինի «startup failed»
   curl https://$CHAT_DOMAIN/api/v1/messenger/conversations   # 401/404 JSON, ոչ թե կապի սխալ
   ```

## 3. Vercel (web) env-երը

> Նախքան այս քայլը `vercel.json`-ի `rewrites`-ում, `/api/v1/(.*)` կանոնից **առաջ**, ավելացրու՝
> `{ "source": "/api/v1/messenger/(.*)", "destination": { "service": "web" } },`
> (այն միտումնավոր հանված է, քանի դեռ Messenger host չկա)։

| Փոփոխական                    | Արժեք                                                                        |
| ---------------------------- | ---------------------------------------------------------------------------- |
| `MEDUZELLAR_API_ORIGIN`      | `https://<CHAT_DOMAIN>`                                                      |
| `MDZ_PROXY_SECRET`           | 64 hex նիշ (`openssl rand -hex 32`), **նույնը** Oracle-ի `messenger.env`-ում |
| `MEDUZELLAR_REALTIME_ORIGIN` | `https://<CHAT_DOMAIN>`                                                      |
| `PLATFORM_PUBLIC_ORIGIN`     | `https://meduzellar.vercel.app` (արդեն կա)                                   |

Հետո Redeploy։ Vercel-ի **API** service-ում `MESSENGER_ENABLED`-ը **չդնել**։

## 4. Ստուգում

`/chat`-ում «Private chats aren’t available» պետք է անհետանա. կարող ես փնտրել մարդ և գրել։ Երկու browser-ով ստուգիր, որ message-ը գալիս է live։
