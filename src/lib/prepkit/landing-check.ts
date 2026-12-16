import type { InterviewMode } from "./sign-in-intent";

/**
 * The instant "quick check" on the home page try-it card. It runs only in
 * the visitor's browser, sends nothing, and calls no model: it looks for a
 * few things an interviewer listens for in each practice mode and quotes the
 * visitor's own sentence when it finds one. It is a pattern check, not an
 * assessment, so it reports found / missing / not checked and never a score.
 *
 * Every quote is an exact substring of the answer (the same rule the AI
 * report's evidence follows). Keyword cues are match patterns, not UI copy,
 * so they live here rather than in the catalogs. When the answer's script
 * has no cue table, a keyword signal is "not checked" instead of a guess.
 */

export type LandingSignalStatus = "found" | "missing" | "not_checked";
export type LandingSignal = {
  id: LandingSignalId;
  status: LandingSignalStatus;
  /** Exact substring of the answer, or null when nothing was found. */
  quote: string | null;
};

type CueLanguage = "en" | "es" | "fr" | "de" | "ru" | "ar" | "zh" | "ja";

type Concept = {
  /** Script-independent pattern, checked first (digits, O(n), units). */
  neutral?: RegExp;
  /** Regex source fragments per language, joined with `|`. */
  cues: Record<CueLanguage, string>;
};

// Latin and Cyrillic cues match at a word start (stems allowed); Arabic,
// Chinese and Japanese cues match anywhere, since words carry attached
// prefixes or are not space separated.
const WORD_START: Record<CueLanguage, boolean> = {
  en: true,
  es: true,
  fr: true,
  de: true,
  ru: true,
  ar: false,
  zh: false,
  ja: false,
};

const SCALE =
  /\d[\d\s,.]*\s*(?:k|m|b|%|ms|s|rps|qps|gb|tb|mb|req|requests|users|\/s|\/sec|per second)(?![\p{L}])/iu;

const CONCEPTS = {
  // ── technical ──
  approach: {
    cues: {
      en: "hash|map|dictionar|array|list|tree|graph|stack|queue|heap|sort|binary search|two pointer|loop|pass|recurs|dynamic programming|memo|bfs|dfs|greedy|set\\b",
      es: "hash|mapa|diccionario|arreglo|lista|árbol|grafo|pila|cola|montículo|orden|búsqueda binaria|dos punteros|bucle|recorrid|recurs|programación dinámica",
      fr: "hash|table de hachage|dictionnaire|tableau|liste|arbre|graphe|pile|tas|tri\\b|recherche binaire|deux pointeurs|boucle|parcour|récurs|programmation dynamique",
      de: "hash|map|wörterbuch|array|liste|baum|graph|stack|stapel|queue|heap|sortier|binäre suche|zwei zeiger|schleife|durchlauf|rekurs|dynamische programmierung",
      ru: "хеш|хэш|словар|массив|список|дерев|граф|стек|очеред|куч|сортир|бинарн|двух указател|цикл|проход|рекурс|динамическ",
      ar: "هاش|خريطة|قاموس|مصفوفة|قائمة|شجرة|رسم بياني|مكدس|طابور|كومة|ترتيب|بحث ثنائي|مؤشرين|حلقة|تمريرة|عود|برمجة ديناميكية",
      zh: "哈希|字典|数组|列表|链表|树|图|栈|队列|堆|排序|二分|双指针|循环|遍历|递归|动态规划|贪心",
      ja: "ハッシュ|辞書|配列|リスト|木|グラフ|スタック|キュー|ヒープ|ソート|二分探索|二つのポインタ|ループ|走査|再帰|動的計画法|貪欲",
    },
  },
  complexity: {
    neutral: /\bO\s*\(\s*[^)\s][^)]{0,15}\)/u,
    cues: {
      en: "linear time|constant time|log n|time complexity|space complexity|quadratic",
      es: "tiempo lineal|tiempo constante|complejidad|cuadrátic",
      fr: "temps linéaire|temps constant|complexité|quadratique",
      de: "lineare zeit|konstante zeit|komplexität|laufzeit|quadratisch",
      ru: "линейн|константн|сложност|квадратичн",
      ar: "زمن خطي|زمن ثابت|تعقيد|تربيعي",
      zh: "线性时间|常数时间|复杂度|平方",
      ja: "線形時間|定数時間|計算量|二乗",
    },
  },
  edgeCases: {
    cues: {
      en: "edge case|corner case|empty|null|duplicate|negative|overflow|no solution|invalid|zero",
      es: "caso límite|casos límite|vací|nulo|duplicad|negativ|desbordamiento|sin solución|inválid|cero",
      fr: "cas limite|cas limites|vide|nul|doublon|négati|dépassement|pas de solution|invalide|zéro",
      de: "randfall|randfälle|grenzfall|leer|null|duplikat|negativ|überlauf|keine lösung|ungültig",
      ru: "краев|граничн|пуст|null|дубликат|повтор|отрицательн|переполнен|нет решения|некорректн|ноль",
      ar: "حالة حدية|حالات حدية|فارغ|قيمة فارغة|مكرر|سالب|فيض|لا يوجد حل|غير صالح|صفر",
      zh: "边界|空数组|空值|重复|负数|溢出|无解|非法|为空",
      ja: "エッジケース|境界|空の|重複|負の|オーバーフロー|解がない|不正|ゼロ",
    },
  },
  verification: {
    cues: {
      en: "test|example|walk through|dry run|verify|check it|trace",
      es: "prueba|ejemplo|verific|comprob",
      fr: "test|exemple|vérifi|dérouler",
      de: "test|beispiel|überprüf|prüf|durchspiel",
      ru: "тест|пример|провер",
      ar: "اختبار|مثال|تحقق|أتحقق|تتبع",
      zh: "测试|例子|示例|验证|走一遍",
      ja: "テスト|例|検証|確認",
    },
  },
  // ── behavioral ──
  context: {
    cues: {
      en: "project|team|launch|deadline|customer|release|sprint|migration|incident|when i was|at my",
      es: "proyecto|equipo|lanzamiento|plazo|cliente|versión|sprint|migración|incidente",
      fr: "projet|équipe|lancement|échéance|client|version|sprint|migration|incident",
      de: "projekt|team|launch|deadline|frist|kunde|release|sprint|migration|vorfall",
      ru: "проект|команд|запуск|дедлайн|срок|клиент|релиз|спринт|миграц|инцидент",
      ar: "مشروع|فريق|إطلاق|موعد|عميل|إصدار|سبرنت|ترحيل|حادث",
      zh: "项目|团队|上线|发布|截止|客户|迭代|迁移|事故",
      ja: "プロジェクト|チーム|ローンチ|リリース|締め切り|顧客|スプリント|移行|障害",
    },
  },
  ownAction: {
    cues: {
      en: "i\\b|i'd|i’d|i've|i’ve|my\\b",
      es: "yo\\b|propuse|decidí|hice|escribí|hablé|lideré|mi\\b",
      fr: "je\\b|j'|j’|moi\\b",
      de: "ich\\b",
      ru: "я\\b",
      ar: "أنا|قمت|اقترحت|كتبت|قررت|تحدثت",
      zh: "我(?!们)",
      ja: "私|僕|自分",
    },
  },
  result: {
    neutral: /\d\s*%|\d\s*[x×](?![\p{L}])/u,
    cues: {
      en: "result|shipped|reduced|improved|saved|increased|outcome|launched|fixed|the data showed",
      es: "resultado|lanzamos|reduj|mejor|ahorr|aument|solucion",
      fr: "résultat|livré|réduit|amélior|économis|augment|résolu",
      de: "ergebnis|ausgeliefert|reduziert|verbessert|gespart|erhöht|gelöst",
      ru: "результат|выпустил|сократил|снизил|улучшил|сэконом|увеличил|исправил",
      ar: "نتيجة|أطلقنا|خفض|حسن|وفر|زاد|أصلح",
      zh: "结果|上线了|减少|降低|提升|节省|增加|解决",
      ja: "結果|リリースした|削減|改善|節約|増加|解決",
    },
  },
  reflection: {
    cues: {
      en: "learned|next time|differently|in hindsight|lesson|taught me|now i",
      es: "aprendí|la próxima vez|de otra manera|lección|me enseñó",
      fr: "appris|la prochaine fois|autrement|leçon|m'a appris|m’a appris",
      de: "gelernt|nächstes mal|anders machen|lektion|im nachhinein",
      ru: "научил|понял|в следующий раз|иначе|урок",
      ar: "تعلمت|في المرة القادمة|بشكل مختلف|درس",
      zh: "学到|下次|反思|教训|如果重来",
      ja: "学んだ|次回|振り返|教訓",
    },
  },
  // ── system design ──
  requirements: {
    cues: {
      en: "requirement|constraint|clarify|ask|assum|what we are protecting|what we're protecting|per client|sla|availability|latency",
      es: "requisit|restricci|aclarar|pregunt|supon|por cliente|disponibilidad|latencia",
      fr: "exigence|contrainte|clarifi|demander|suppos|par client|disponibilité|latence",
      de: "anforderung|einschränkung|klären|fragen|annahme|pro kunde|verfügbarkeit|latenz",
      ru: "требован|ограничен|уточн|спрос|предполож|на клиента|доступност|задержк",
      ar: "متطلب|قيود|توضيح|أسأل|افتراض|لكل عميل|توافر|زمن الاستجابة",
      zh: "需求|约束|澄清|先问|假设|每个客户|可用性|延迟",
      ja: "要件|制約|確認|質問|前提|クライアントごと|可用性|レイテンシ",
    },
  },
  scale: {
    neutral: SCALE,
    cues: {
      en: "thousand|million|billion|per second|peak",
      es: "mil\\b|millón|millones|por segundo|pico",
      fr: "mille|million|milliard|par seconde|pic",
      de: "tausend|million|milliarde|pro sekunde|spitze",
      ru: "тысяч|миллион|миллиард|в секунду|пик",
      ar: "ألف|مليون|مليار|في الثانية|ذروة",
      zh: "千|万|亿|每秒|峰值",
      ja: "千|万|億|毎秒|ピーク",
    },
  },
  components: {
    cues: {
      en: "cache|redis|database|db\\b|queue|load balancer|cdn|gateway|edge|shard|replica|kafka|postgres|token bucket",
      es: "caché|redis|base de datos|cola|balanceador|cdn|gateway|borde|shard|réplica|kafka",
      fr: "cache|redis|base de données|file d'attente|file d’attente|répartiteur|cdn|passerelle|shard|réplique|kafka",
      de: "cache|redis|datenbank|warteschlange|load balancer|cdn|gateway|shard|replikat|kafka",
      ru: "кэш|кеш|redis|база данных|баз данных|очеред|балансировщик|cdn|шлюз|шард|реплик|kafka",
      ar: "ذاكرة مؤقتة|كاش|redis|قاعدة بيانات|طابور|موازن|cdn|بوابة|نسخة متماثلة|kafka",
      zh: "缓存|redis|数据库|队列|负载均衡|cdn|网关|分片|副本|kafka|令牌桶",
      ja: "キャッシュ|redis|データベース|キュー|ロードバランサ|cdn|ゲートウェイ|シャード|レプリカ|kafka|トークンバケット",
    },
  },
  tradeoff: {
    cues: {
      en: "trade-off|tradeoff|downside|instead of|versus|vs\\b|at the cost of|on the other hand|whereas|pros and cons",
      es: "compensaci|desventaja|en lugar de|frente a|a costa de|por otro lado|mientras que",
      fr: "compromis|inconvénient|au lieu de|par rapport à|au prix de|en revanche|alors que",
      de: "abwägung|kompromiss|nachteil|statt|anstatt|gegenüber|auf kosten|andererseits|während",
      ru: "компромисс|недостат|минус|вместо|по сравнению|ценой|с другой стороны|тогда как",
      ar: "مفاضلة|عيب|بدلا من|بدلاً من|مقابل|على حساب|من ناحية أخرى",
      zh: "权衡|取舍|缺点|而不是|相比|代价|另一方面",
      ja: "トレードオフ|欠点|代わりに|比べ|犠牲|一方で",
    },
  },
  // ── generative AI ──
  grounding: {
    cues: {
      en: "retriev|rag\\b|ground|context|prompt|fine-tun|embedding|vector|citation|cite|source",
      es: "recupera|rag\\b|fundament|contexto|prompt|ajuste fino|embedding|vector|cita|fuente",
      fr: "récupér|rag\\b|ancr|contexte|prompt|fine-tun|embedding|vecteur|citation|source",
      de: "retrieval|abruf|rag\\b|kontext|prompt|fine-tun|embedding|vektor|zitat|quelle",
      ru: "поиск|извлечен|rag\\b|контекст|промпт|дообуч|эмбеддинг|вектор|цитат|источник",
      ar: "استرجاع|rag|سياق|موجه|ضبط دقيق|تضمين|متجه|استشهاد|مصدر",
      zh: "检索|rag|上下文|提示|微调|嵌入|向量|引用|来源",
      ja: "検索|rag|コンテキスト|プロンプト|ファインチューニング|埋め込み|ベクトル|引用|出典",
    },
  },
  evaluation: {
    cues: {
      en: "eval|test set|benchmark|metric|measure|golden|human review|a/b",
      es: "evalua|conjunto de prueba|benchmark|métrica|medir|revisión humana",
      fr: "évalu|jeu de test|benchmark|métrique|mesur|revue humaine",
      de: "evaluier|testset|benchmark|metrik|mess|menschliche prüfung",
      ru: "оцен|тестов|бенчмарк|метрик|измер|ручн",
      ar: "تقييم|مجموعة اختبار|معيار|مقياس|قياس|مراجعة بشرية",
      zh: "评估|测试集|基准|指标|衡量|人工审核",
      ja: "評価|テストセット|ベンチマーク|指標|測定|人手",
    },
  },
  risk: {
    cues: {
      en: "hallucinat|making up|made up|guardrail|safety|refus|fallback|escalat|human in the loop|bias|privacy|injection|flag",
      es: "alucina|inventa|salvaguarda|seguridad|rechaz|respaldo|escala|sesgo|privacidad|inyección|marcar",
      fr: "hallucin|invente|garde-fou|sécurité|refus|repli|escalad|biais|confidentialité|injection|signal",
      de: "halluzin|erfind|leitplanke|sicherheit|ablehn|fallback|eskal|bias|datenschutz|injection|markier",
      ru: "галлюцин|выдумыва|ограничител|безопасност|отказ|запасн|эскалац|предвзят|приватност|инъекц|помеча",
      ar: "هلوس|يختلق|حواجز|أمان|رفض|بديل|تصعيد|تحيز|خصوصية|حقن|تمييز",
      zh: "幻觉|编造|护栏|安全|拒绝|兜底|升级|偏见|隐私|注入|标记",
      ja: "ハルシネーション|でっち上げ|ガードレール|安全|拒否|フォールバック|エスカレーション|バイアス|プライバシー|インジェクション",
    },
  },
  cost: {
    cues: {
      en: "cost|latency|token|budget|cheaper|smaller model|throughput",
      es: "costo|coste|latencia|token|presupuesto|más barato|modelo más pequeño",
      fr: "coût|latence|token|jeton|budget|moins cher|modèle plus petit",
      de: "kosten|latenz|token|budget|günstiger|kleineres modell",
      ru: "стоимост|задержк|токен|бюджет|дешевл|меньш модел",
      ar: "تكلفة|زمن الاستجابة|رموز|توكن|ميزانية|أرخص|نموذج أصغر",
      zh: "成本|延迟|令牌|token|预算|更便宜|更小的模型",
      ja: "コスト|レイテンシ|トークン|予算|安い|小さいモデル",
    },
  },
} as const satisfies Record<string, Concept>;

export type LandingSignalId = keyof typeof CONCEPTS;

/** The four things the quick check listens for in each practice mode. */
export const LANDING_CHECK_SIGNALS = {
  technical: ["approach", "complexity", "edgeCases", "verification"],
  behavioral: ["context", "ownAction", "result", "reflection"],
  system_design: ["requirements", "scale", "components", "tradeoff"],
  genai: ["grounding", "evaluation", "risk", "cost"],
} as const satisfies Record<InterviewMode, readonly LandingSignalId[]>;

const CUE_LANGUAGES = Object.keys(WORD_START) as CueLanguage[];

function compile(id: LandingSignalId): RegExp {
  const concept: Concept = CONCEPTS[id];
  const parts = CUE_LANGUAGES.map((language) => {
    // `\b` is ASCII-only in JS; a cue's trailing `\b` means "no letter or
    // digit follows" in every script.
    const body = concept.cues[language].replaceAll("\\b", "(?![\\p{L}\\p{N}])");
    return WORD_START[language]
      ? `(?<![\\p{L}\\p{N}])(?:${body})`
      : `(?:${body})`;
  });
  return new RegExp(parts.join("|"), "iu");
}
const COMPILED = new Map<LandingSignalId, RegExp>();
function cueRegex(id: LandingSignalId): RegExp {
  let regex = COMPILED.get(id);
  if (!regex) {
    regex = compile(id);
    COMPILED.set(id, regex);
  }
  return regex;
}

/** Sentences as exact, trimmed substrings of the answer. */
export function landingSentences(answer: string, locale: string): string[] {
  const out: string[] = [];
  const push = (part: string) => {
    const trimmed = part.trim();
    if (trimmed) out.push(trimmed);
  };
  if (typeof Intl !== "undefined" && "Segmenter" in Intl) {
    const segmenter = new Intl.Segmenter(locale, { granularity: "sentence" });
    for (const { segment } of segmenter.segment(answer)) {
      for (const line of segment.split("\n")) push(line);
    }
    return out;
  }
  for (const match of answer.matchAll(/[^.!?。！？؟\n]+[.!?。！？؟]*/gu))
    push(match[0]);
  return out;
}

const SUPPORTED_SCRIPT =
  /[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Arabic}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
const LETTER = /\p{L}/u;

/** True when most letters are in a script the cue tables cover. */
export function hasCueScript(answer: string): boolean {
  let letters = 0;
  let supported = 0;
  for (const char of answer) {
    if (!LETTER.test(char)) continue;
    letters++;
    if (SUPPORTED_SCRIPT.test(char)) supported++;
  }
  return letters > 0 && supported / letters >= 0.5;
}

export function checkLandingAnswer({
  mode,
  answer,
  locale,
}: {
  mode: InterviewMode;
  answer: string;
  locale: string;
}): { signals: LandingSignal[] } {
  const sentences = landingSentences(answer, locale);
  const cuesApply = hasCueScript(answer);
  const signals = LANDING_CHECK_SIGNALS[mode].map((id): LandingSignal => {
    const concept: Concept = CONCEPTS[id];
    const neutral = concept.neutral
      ? sentences.find((sentence) => concept.neutral?.test(sentence))
      : undefined;
    const keyword =
      neutral ??
      (cuesApply
        ? sentences.find((sentence) => cueRegex(id).test(sentence))
        : undefined);
    // Evidence rule: a quote is shown only when it is the visitor's own text.
    if (keyword && answer.includes(keyword))
      return { id, status: "found", quote: keyword };
    return { id, status: cuesApply ? "missing" : "not_checked", quote: null };
  });
  return { signals };
}
