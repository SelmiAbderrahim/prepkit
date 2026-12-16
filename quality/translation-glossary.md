# PrepKit translation glossary

This is the approved terminology contract for PrepKit's public and member
surfaces. English is the source catalog. Product chrome is translated
into all eight supported locales, while imported listing, question, roadmap,
company-process, repository, and license text remains in its recorded source
language. An English source body must carry `lang="en"`, safe bidi handling,
and the localized source-language notice. Do not silently translate it.

Last reviewed: 2026-09-30.

## Approved PrepKit terms

Brand, provider, protocol, and license identifiers keep their registered
spelling. The words around them should be natural in the target language.

| Concept | en | es | fr | de | ar | ru | zh | ja |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| listing | listing | ficha | fiche | Eintrag | إدراج | карточка | 条目 | 掲載情報 |
| directory | directory | directorio | répertoire | Verzeichnis | دليل | каталог | 目录 | ディレクトリ |
| roadmap | roadmap | hoja de ruta | feuille de route | Roadmap | خريطة طريق | дорожная карта | 路线图 | ロードマップ |
| node | step | paso | étape | Schritt | خطوة | шаг | 步骤 | ステップ |
| progress | progress | progreso | progression | Fortschritt | التقدم | прогресс | 进度 | 進み具合 |
| favorite | favorite | favorito | favori | Favorit | مفضلة | избранное | 收藏 | お気に入り |
| company guide | company guide | guía de empresa | guide d’entreprise | Unternehmensleitfaden | دليل الشركة | руководство по компании | 公司指南 | 企業ガイド |
| question bank | question bank | banco de preguntas | banque de questions | Fragenkatalog | بنك الأسئلة | банк вопросов | 题库 | 問題集 |
| BYOK | BYOK | BYOK | BYOK | BYOK | BYOK | BYOK | BYOK | BYOK |
| provider key | provider key | clave del proveedor | clé du fournisseur | Anbieterschlüssel | مفتاح مزود الخدمة | ключ провайдера | 服务商密钥 | プロバイダーキー |
| mock interview | practice interview | entrevista de práctica | entretien d’entraînement | Übungsgespräch | مقابلة تدريبية | тренировочное собеседование | 模拟面试 | 模擬面接 |
| rubric | evaluation rubric | rúbrica de evaluación | grille d’évaluation | Bewertungsraster | معايير التقييم | критерии оценки | 评分标准 | 評価基準 |
| attribution | attribution | atribución | attribution | Quellenangabe | نَسب المصدر | указание авторства | 署名 | 出典表記 |
| license | license | licencia | licence | Lizenz | ترخيص | лицензия | 许可 | ライセンス |
| share-alike | share-alike | compartir igual | partage dans les mêmes conditions | Weitergabe unter gleichen Bedingungen | المشاركة بالمثل | на тех же условиях | 相同方式共享 | 継承 |
| link-only | link-only | solo enlace | lien uniquement | nur verlinkt | رابط فقط | только ссылка | 仅链接 | リンクのみ |
| submission | submission | propuesta | proposition | Einreichung | طلب إدراج | заявка | 提交内容 | 提案 |
| badge | badge | insignia | badge | Badge | شارة | значок | 徽章 | バッジ |
| Forward Deployed Engineer | Forward Deployed Engineer | Ingeniero Forward Deployed | Ingénieur Forward Deployed | Forward Deployed Engineer (FDE) | مهندس النشر الأمامي | Инженер Forward Deployed (FDE) | 前线部署工程师 | フォワードデプロイドエンジニア |
| AI engineer | AI engineer | Ingeniero de IA | Ingénieur en IA | KI-Engineer | مهندس ذكاء اصطناعي | Инженер по ИИ | AI 工程师 | AIエンジニア |

### AI engineer

The role of building products with language models (prompting, retrieval,
evaluation, agents, LLM system design), distinct from the machine learning
engineer who trains models. `de` uses `KI-Engineer`, following the catalog's
`KI-` compounds (`KI-Kompetenz`, `Entwurf von KI-Systemen`); `zh` and `ja` keep
`AI` as the catalog already does. Native review: confirm `KI-Engineer` against
German job titles (where `AI Engineer` is also common) and the `ru` head noun.

### Forward Deployed Engineer

Decision by the `translation-manager` role. It is a recent English job title and
no settled translation was found during review, so a literal rendering
("ingeniero desplegado en primera línea", "инженер передового развертывания")
would not be recognized as the same job. The words `Forward Deployed` therefore
stay in English everywhere outside `ar`, `zh` and `ja`. `es`, `fr` and `ru` put
their own head noun in front (`Ingeniero Forward Deployed`,
`Ingénieur Forward Deployed`, `Инженер Forward Deployed (FDE)`); `de` keeps the
English title, because German technical job titles often stay in English, and
adds the abbreviation (`Forward Deployed Engineer (FDE)`). `ar`, `zh` and `ja` use a native
descriptive form so the title reads naturally in running text:
`مهندس النشر الأمامي`, `前线部署工程师` and `フォワードデプロイドエンジニア`. The
subject name follows the same rule (`Ingeniería Forward Deployed`,
`Ingénierie Forward Deployed`, `Forward Deployed Engineering (FDE)` in `de` and
`ru`, `هندسة النشر الأمامي`, `前线部署工程`, `フォワードデプロイドエンジニアリング`).
In prose, every locale may also write the title in its catalog form above and
explain the abbreviation `FDE`, which stays Latin, on first use. Variant titles
(Forward Deployed Software Engineer, FDSE, Deployment Strategist, Solutions
Engineer, Customer Engineer) are search synonyms and explanatory copy only;
they keep their English spelling.

## Fixed meaning contracts

- BYOK means that the provider key is kept in browser memory or
  `sessionStorage`, leaves the browser only in a request sent directly to the
  member's selected provider over TLS, and never reaches a PrepKit server.
  Provider charges and retention terms still apply.
- The AI-policy disclaimer means: policies change quickly; the member must
  confirm the current rule and round with their recruiter; PrepKit is for
  practice before an interview and is not a live-interview copilot.
- Practice feedback is not a hiring prediction, score guarantee, credential,
  or promise of an interview outcome. Missing evidence is `not assessed`.
- `AGPL-3.0`, `MIT License`, `CC BY 4.0`, `CC BY-SA 4.0`, `OpenRouter`,
  `roadmap.sh`, `NeetCode.io`, model identifiers, repository names, and URLs
  are identifiers. Do not translate or transliterate them.

## Qualified human-review flags

These translations carry binding or jurisdiction-sensitive meaning. Keep the
current reviewed wording until a qualified native-language legal reviewer
approves a change. Do not resolve these flags by guesswork.

| Scope | Locales | Human review required |
| --- | --- | --- |
| Terms, Privacy, Acceptable Use | es, fr, de, ar, ru, zh, ja | Native legal review for enforceability, defined terms, cancellation, deletion, liability, governing-law, and consumer-rights wording |
| BYOK notice and privacy disclosures | all non-English locales | Privacy counsel plus native review of key custody, direct provider transport, retention, and provider-cost wording |
| AI-interview policy notice | all non-English locales | Native review must preserve “policies change quickly”, round scope, recruiter confirmation, practice-only use, and no outcome guarantee |
| Copyright, DMCA, attribution, and share-alike notices | all non-English locales | Copyright counsel plus native review; license names and SPDX-style identifiers remain unchanged |
| Arabic consent and interview-report copy | ar | Native Arabic review for polite register, bidi isolation, practice-only meaning, no key custody, and no hiring prediction |

Pending review: 2026-12-16.1 free-product and no-tracking drafts.

- Keys: terms sections 0 and 1; privacy sections 0, 2, 3, 4, 6 and 7; cookies
  sections 1 and 2; newsletter, do-not-sell and account-data sections; byok
  sections 1 and 2; sub-processors section 0; accessibility section 1; the
  changelog's first section; `landing.faq.items.*`; and the operator notice
  keys under `prepkit.legal.ui` (`definedTerms`, `legalNoticeHeading`,
  `lawQualifier`, `takedownRoute`, `sourceOnRequest`, `controller`), in es, fr,
  de, ar, ru, zh and ja.
- These are accurate drafts, not approved binding translations. What reviewers
  must preserve: the mandatory consumer-protection qualifier; no analytics,
  advertising or payment; purchase records from earlier versions are kept; no
  "DMCA designated agent"; the `{entity}`, `{address}` and `{email}` arguments
  and their `<v>` and `<link>` tags.

Pending review: 2026-12-14.1 drafting-note removal.

- Keys: `prepkit.legal.pages.terms.sections.2`,
  `prepkit.legal.pages.privacy.sections.0/1/3/4.body`,
  `prepkit.legal.pages.contact.description`,
  `prepkit.legal.pages.contact.sections.0/1`,
  `prepkit.legal.pages.security.sections.0/1.body`,
  `prepkit.legal.pages.open-source.sections.0.body`,
  `prepkit.legal.pages.about.sections.1.body`,
  `prepkit.legal.pages.sub-processors.sections.1.body`,
  `prepkit.legal.pages.takedown.sections.1.body`,
  `prepkit.legal.pages.changelog.sections.0`, and the new
  `prepkit.legal.ui.operatorFallback`, `operatedBy`, `controller` and
  `contactHeading` in es, fr, de, ar, ru, zh and ja.
- These are accurate drafts, not approved binding translations. They remove
  internal notes and claim nothing new: no governing law, lawful basis,
  retention period, transfer safeguard or DMCA status is asserted. Native
  legal review (Terms, Privacy), privacy counsel (controller sentence) and
  copyright counsel (takedown) must confirm them under the flags above.
- What reviewers must preserve: "no arbitration clause and no liability cap";
  the GDPR/UK GDPR rights list; "no retention period is published here for
  backups or hosting logs"; "no adequacy decision, contractual transfer
  safeguard or EU or UK representative is claimed"; "no DMCA safe-harbor
  status, counter-notice procedure or response deadline is claimed"; the
  `{entity}`, `{address}` and `{email}` arguments and their `<v>`/`<link>`
  tags.

Pending review: 2026-10-07.1 BYOK storage drafts.

- Keys: `prepkit.legal.pages.byok.sections.0.body`,
  `prepkit.legal.pages.cookies.sections.1.body`,
  `prepkit.legal.pages.changelog.sections.0.body`,
  `prepkit.practice.keyHelp`, `prepkit.practice.keyConnect.trust` and
  `prepkit.member.privacy.retention.key` in es, fr, de, ar, ru, zh and ja.
- Why the reviewed wording was replaced before review: the opt-in "Keep my
  key for this tab" vault and "Connect with OpenRouter" made the earlier
  "memory only" wording false. The BYOK fixed-meaning contract above already
  permits `sessionStorage`. These are accurate drafts, not approved binding
  translations. They need privacy counsel plus native review under the BYOK
  flag before anyone relies on them as binding.
- What reviewers must preserve: memory by default; opt-in tab storage and its
  removal triggers; session restore and script-readable risk; the one-time
  code that PrepKit's server can see; the verifier and key never reaching
  PrepKit; never cookies or localStorage; OpenRouter credits and retention.
- Existing register drift, not introduced here: the de BYOK page
  (`byok.sections.1`, `metaDescription`) and changelog use "du" while the
  register rule says "Sie" (the new de legal sentences are impersonal), and
  the es legal pages use "tú" while the rule says "usted".

## Parity commands

Run these from the repository root:

```bash
pnpm i18n:parity
pnpm i18n:hardcoded
pnpm i18n:glossary
pnpm i18n:references
```

The reference audit covers every PrepKit catalog leaf and every static or
bounded-dynamic PrepKit translation lookup.

## Register

- de: **Sie** everywhere. es: **usted** in legal text, **tú** elsewhere.
- zh: **您**, with full-width punctuation between CJK characters.
- ja: です/ます style. ar: polite, with Latin tokens isolated for bidi order.
- fr: a space before `;`, `:`, `!` and `?`.
