# Individual Professional Onboarding — իրականացման պլան (2026-12-08)

**Կարգավիճակ.** PLANNING_ONLY. Այս փաստաթուղթը լիազորում չէ. կոդ, schema, migration, API կամ էջ չի ստեղծվել։

**Թարմացում.** Սեփականատերը լիազորել է §3-ը. տես [իրականացման գրառումը](B03A_AUTHORIZATION_AND_IMPLEMENTATION_2026-12-08.md)։

## 1. Ինչու է իրականացումը կանգնած

| Արգելք                                                                                            | Հիմք                                                                               |
| ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Մասնագիտական պրոֆիլը Professional Network դոմենինն է, այսինքն B-03։ B-02–B-12-ը լիազորված չեն     | [AGENTS.md](../../AGENTS.md), [readiness plan](READINESS_AND_IMPLEMENTATION_HY.md) |
| B-03-ը կախված է B-01-ից **և B-02-ից** (Audit, Config, Notifications, Storage) և privacy review-ից | նույն տեղը                                                                         |
| `/onboarding` էջը (DSG-05) `NOT_AUTHORIZED` է, 4 reference նկարներից 4-ը բացակայում են            | [DSG-05](../design/pages/05-onboarding/SPECIFICATION.md)                           |
| Պրոֆիլի խմբագրումը (DSG-10) `NOT_AUTHORIZED` է                                                    | [DSG-10](../design/pages/10-profile/SPECIFICATION.md)                              |
| Production-ում բաց է միայն Identity-ն                                                             | [G-11](G11_PRODUCTION_AUTHORIZATION_2026-12-05.md)                                 |

## 2. Ներկա կոդի և առաջադրանքի անհամապատասխանությունները

1. **Account type գոյություն չունի։** Կա միայն `identity.account.onboarding_intent` (`USER` / `OFFICE` / `NULL`)։ Այն client-ից եկող նախընտրություն է, կարող է փոխվել `completeAccount`-ով, և schema-ի մեկնաբանությամբ երբեք authorization role չէ։ Ճարտարապետությամբ կա մեկ Identity (մարդ), իսկ Office-ը workspace է։ Organizations մոդուլը դեռ չկա։
2. **`/chat` էջ գոյություն չունի** ոչ մի branch-ում։ Մուտքից հետո ACTIVE հաշիվը գնում է `/`, մյուսները՝ `/account/complete`։
3. **Գործող API պայմանագիրը ավելի նեղ է։** `updateProfile`-ը սահմանում է `displayName`, `bio`, `skills ≤50`, `visibility`։ Ուղղությունները, մակարդակները, նախընտրությունները և onboarding state-ը պայմանագրի ընդլայնում են։
4. **i18n շերտ չկա** `apps/web`-ում։ Առաջադրանքի «reuse existing i18n»-ը կիրառելի չէ։

## 3. Առաջարկվող նեղ փաթեթ՝ B-03a «Own professional profile»

Միայն սեփական, **private** պրոֆիլ։ Առանց public view-ի, որոնման, CV-ի, portfolio-ի, աշխատանքների և ֆայլերի։ Այդ սահմանով B-02-ի Storage, Notifications և Config մասերը պետք չեն. B-02-ից այս կախվածության բացառումը պետք է գրվի լիազորման մեջ։ Միայն development և disposable database։

### Սեփականություն և սահմաններ

- Տվյալի տեր՝ Professional Network, `professional_network` schema, [ADR-013/014](ADR-014-PLATFORM-DB-ROLES-AND-CROSS-DOMAIN_ENFORCEMENT_HY.md) դերերով։
- Identity-ից միայն public contract՝ `{accountId, state, onboardingIntent}`։ Cross-schema FK կամ Identity աղյուսակի ընթերցում չկա։
- Onboarding state-ը պահվում է Network-ում և չի ազդում account state-ի, session-ի կամ թույլտվությունների վրա։

### Տվյալների մոդել (հայեցակարգային)

| Entity                   | Բովանդակություն                                                                                                                          |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `professional_profile`   | `account_id` (unique), status, onboarding state (`NOT_STARTED/IN_PROGRESS/COMPLETED/SKIPPED`), ընթացիկ քայլ, availability flags, version |
| `profile_specialization` | specialization code, ընտրովի level, `is_primary` (առավելագույնը մեկ), unique (profile, code)                                             |
| `profile_skill`          | skill code, unique (profile, code), ≤50 ըստ գործող պայմանագրի                                                                            |
| `profile_preference`     | workplace arrangement և employment type՝ առանձին                                                                                         |

Ուղղությունները (categories) դուրս են բերվում ընտրված մասնագիտացումներից և առանձին ընտրված ուղղությունների ցանկից։

**Taxonomy.** Մեկ աղբյուր `packages/domains/professional-network`-ում՝ կայուն code, կապ category-ի հետ, `active` դրոշ, `en/hy/ru` label։ API-ն այն տրամադրում է web-ին և նույն ցանկով validate է անում։ «Other»-ը յուրաքանչյուր category-ում առանձին code է՝ առանց ազատ տեքստի առաջին փուլում։ Job title, leadership, student status և level-ը տարբեր չափումներ են. §6.15-ի «… Student» կետերը մնում են մասնագիտական հետաքրքրության code-եր և չեն փոխարինում status-ին։

### API

| Operation                                    | Վարք                                         |
| -------------------------------------------- | -------------------------------------------- |
| `GET /api/v1/network/taxonomy`               | կատալոգ, cacheable                           |
| `GET /api/v1/network/me/profile`             | սեփական պրոֆիլ կամ `NOT_STARTED`             |
| `PATCH /api/v1/network/me/profile`           | քայլի պահպանում, `If-Match`, մեկ transaction |
| `POST /api/v1/network/me/profile/onboarding` | `complete` կամ `skip`                        |

Բոլորը՝ FULL session և ACTIVE account, գործող Origin և CSRF ստուգումներ, strict zod schema (անհայտ դաշտը մերժվում է), body size limit, սահմաններ (օր.՝ 16 category, 20 specialization, 50 skill)։ `account_id`-ն վերցվում է միայն session-ից։ `OFFICE`՝ 403։

### UI

- `/onboarding`՝ 5 քայլ. status → directions → specializations → experience և skills (work preferences ընտրովի) → review։ Progress, Back, Continue, Skip for now, Complete profile։
- Որոնում, հեռացվող chip-եր, keyboard և focus management, reduced motion, WCAG 2.2 AA, light/dark, mobile։
- Գործող auth դիզայնի token-ները և asset-ները. Login/Register էջերը չեն փոխվում։
- Ակտիվացումից հետո `USER` + `NOT_STARTED` → `/onboarding`։ `COMPLETED` և `SKIPPED` → `/`։ `IN_PROGRESS` → շարունակել։ Profile API-ի խափանումը տանում է `/`, ոչ `/login`։
- Գործող օգտատերերին՝ չարգելափակող հրավեր, ոչ ստիպողական redirect։
- Խմբագրումը՝ նույն քայլերով `/onboarding?edit=1`, մինչև DSG-10-ի լիազորումը։

### Թեստեր

Unit (taxonomy ամբողջականություն, validation), integration disposable DB-ով (ownership, OFFICE մերժում, կրկնօրինակ, անհայտ code, version conflict, resume, թույլտվությունները չեն փոխվում), Playwright (USER, OFFICE, Google mock, skip, resume, mobile, themes, a11y), գործող auth թեստերի ամբողջ փաթեթը։

### Rollback

Երթուղու և redirect-ի անջատում. նոր աղյուսակները additive են և Identity-ին չեն դիպչում։

## 4. Սեփականատիրոջ որոշումներ

| #   | Հարց                                                                            | Առաջարկ                                                                                                                                                                                                                                                                             |
| --- | ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Լիազորե՞լ B-03a-ն (§3) development-ի համար, ներառյալ migration, API և DSG-05 UI | Այո                                                                                                                                                                                                                                                                                 |
| 2   | Ինչպե՞ս սահմանել Office-ը                                                       | `onboarding_intent = OFFICE` → onboarding չկա, profile API-ն մերժում է. intent-ը ակտիվացումից հետո դառնում է անփոփոխ (փոքր Identity փոփոխություն)։ Սա արտադրանքային կանոն է, ոչ authorization role։ Այլընտրանք՝ իրական account type, որը փոխում է «մեկ Identity» ճարտարապետությունը |
| 3   | Ի՞նչ անել `intent = NULL` հաշիվների հետ (օր.՝ Google մուտք `/login`-ից)         | Մեկ անգամ հարցնել User/Office, բաց թողնելու հնարավորությամբ                                                                                                                                                                                                                         |
| 4   | Ո՞րն է մուտքից հետո նպատակակետը                                                 | `/`, քանի որ `/chat` չկա                                                                                                                                                                                                                                                            |
| 5   | DSG-05-ի reference նկարները                                                     | Թույլ տալ derived դիզայն գործող auth լեզվով կամ տրամադրել նկարներ                                                                                                                                                                                                                   |
| 6   | Production (Vercel)                                                             | Փակ մնա մինչև առանձին G-11 ընդլայնում                                                                                                                                                                                                                                               |

## Հավելված. պահանջված կատալոգը (սեփականատիրոջ առաջադրանքից)

**Status.** Professional, Student, Self-taught Learner, Freelancer, Career Switcher, Technology Enthusiast, Not Yet Specialized, Other։

**Level.** No Experience, Beginner, Trainee, Intern, Junior, Middle, Senior, Lead, Staff, Principal, Distinguished։

**Work.** Arrangement՝ Remote, On-site, Hybrid։ Employment՝ Full-time, Part-time, Freelance, Contract, Internship։ Flags՝ Open to Work, Open to Freelance Projects, Open to Collaboration։

### Specializations (յուրաքանչյուր category-ում նաև Other)

- **Software Development:** Frontend Developer, Backend Developer, Full Stack Developer, Software Engineer, Web Developer, Desktop Application Developer, Mobile Developer, Android Developer, iOS Developer, Game Developer, Embedded Systems Developer, Blockchain Developer, Web3 Developer, AR/VR Developer, Systems Programmer, API & Integration Developer, Low-Code / No-Code Developer
- **Artificial Intelligence & Machine Learning:** AI Engineer, Machine Learning Engineer, Deep Learning Engineer, NLP Engineer, Computer Vision Engineer, Generative AI Engineer, LLM Engineer, AI Researcher, Applied AI Engineer, AI Automation Specialist, Prompt Engineer, MLOps Engineer, AI Solutions Engineer
- **Design & Creative:** UI Designer, UX Designer, UI/UX Designer, Product Designer, Web Designer, Graphic Designer, Motion Designer, 3D Designer, Game Designer, Brand Designer, UX Researcher, Interaction Designer, Design System Specialist, Digital Illustrator, Animator
- **Data & Analytics:** Data Analyst, Data Scientist, Data Engineer, Big Data Engineer, Business Intelligence Developer, Database Administrator, Database Developer, Database Architect, Analytics Engineer, Data Architect, Data Visualization Specialist
- **DevOps, Cloud & Infrastructure:** DevOps Engineer, DevSecOps Engineer, Cloud Engineer, Cloud Architect, Site Reliability Engineer (SRE), Platform Engineer, Infrastructure Engineer, System Administrator, Network Engineer, Network Administrator, Linux Engineer, Build & Release Engineer
- **Cybersecurity:** Cybersecurity Engineer, Security Analyst, Security Engineer, Ethical Hacker, Penetration Tester, Application Security Engineer, Cloud Security Engineer, Security Architect, SOC Analyst, Digital Forensics Specialist, Incident Response Specialist, Information Security Specialist
- **Quality Assurance & Testing:** Manual QA Engineer, Automation QA Engineer, Software Tester, Software Development Engineer in Test (SDET), Performance Testing Engineer, Mobile QA Engineer, Game QA Tester, Accessibility Testing Specialist, QA Lead
- **Architecture & Engineering Leadership:** Software Architect, System Architect, Solutions Architect, Enterprise Architect, Technical Architect, Engineering Manager, Technical Lead, Chief Technology Officer (CTO)
- **Product & Project Management:** Product Manager, Product Owner, Project Manager, Technical Project Manager, Program Manager, Scrum Master, Agile Coach, Business Analyst, System Analyst, Delivery Manager, Product Analyst
- **Digital Marketing & Growth:** Digital Marketing Specialist, SEO Specialist, SEM Specialist, SMM Specialist, Growth Specialist, Content Creator, Content Manager, Technical Writer, Marketing Analyst, E-commerce Specialist, Community Manager, Developer Advocate
- **Hardware, Robotics & IoT:** Hardware Engineer, Electronics Engineer, Firmware Engineer, IoT Engineer, Robotics Engineer, Robotics Developer, Automation Engineer, Computer Engineer, Telecommunications Engineer
- **IT Support & Consulting:** IT Support Specialist, Technical Support Engineer, IT Consultant, Technical Consultant, ERP Specialist, CRM Specialist, Implementation Specialist, IT Operations Specialist
- **HR & Recruitment:** IT Recruiter, Technical Recruiter, Talent Acquisition Specialist, HR Manager, Technical Sourcer, HR Specialist
- **Business & Entrepreneurship:** Founder, Co-Founder, Entrepreneur, Chief Executive Officer (CEO), Business Development Specialist, IT Sales Specialist, Startup Advisor, Business Consultant
- **Education & Research:** Computer Science Student, IT Student, Programming Student, IT Instructor, Programming Mentor, Computer Science Researcher, Technology Researcher
- **Undecided / Exploring:** Exploring IT, Learning Programming, Exploring Artificial Intelligence, Exploring Design, Exploring Technology, Not Sure Yet

### Skills

- **Programming Languages:** TypeScript, JavaScript, Python, C, C++, C#, Java, Go, Rust, Kotlin, Swift, PHP, Ruby, Dart, SQL, Scala, R, Lua, Bash, Assembly
- **Frontend:** HTML, CSS, React, Next.js, Vue.js, Nuxt, Angular, Svelte, SvelteKit, Tailwind CSS, Sass, Redux, Zustand, Webpack, Vite
- **Backend:** Node.js, NestJS, Express, Django, FastAPI, Flask, Spring Boot, ASP.NET Core, Laravel, Ruby on Rails, GraphQL, REST API, gRPC
- **Mobile:** React Native, Flutter, Android SDK, SwiftUI, UIKit, Jetpack Compose, Kotlin Multiplatform
- **Databases & Storage:** PostgreSQL, MySQL, MongoDB, Redis, SQLite, MariaDB, Elasticsearch, Cassandra, DynamoDB, Prisma, TypeORM
- **DevOps & Cloud:** Git, GitHub, GitLab, Docker, Kubernetes, Terraform, Ansible, AWS, Microsoft Azure, Google Cloud, Linux, Nginx, Jenkins, CI/CD, Prometheus, Grafana
- **AI & Data:** PyTorch, TensorFlow, NumPy, Pandas, Scikit-learn, Hugging Face, LangChain, OpenCV, Apache Spark, Jupyter, LLMs, RAG
- **Design:** Figma, Adobe Photoshop, Adobe Illustrator, Blender, After Effects, Framer, Sketch, Cinema 4D, UI Design, UX Design, Prototyping
- **Quality Assurance:** Playwright, Cypress, Selenium, Jest, Vitest, Postman, JMeter, Unit Testing, Integration Testing, E2E Testing
- **Game Development:** Unity, Unreal Engine, Godot, C++, C#, Game Design, 3D Modeling (C++ և C#՝ նույն skill code-ը, ոչ կրկնօրինակ)
- **Software Architecture:** Clean Architecture, Domain-Driven Design, SOLID, Design Patterns, System Design, Distributed Systems, Modular Monolith, Microservices, Event-Driven Architecture
