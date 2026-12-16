import "server-only";

import { type Locale, defaultLocale } from "@/lib/i18n/config";

/**
 * Email string dictionary.
 *
 * Every transactional email's subject, preheader, body chunks, CTA,
 * and footer is here — duplicated across all 8 locales the app ships.
 * Mirrors the same parity rule as `messages/<locale>.json`: a key
 * added here MUST be added for every locale, or the type system will
 * reject it.
 */

interface MagicLinkStrings {
  subject: string;
  preheader: string;
  heading: string;
  body: string;
  cta: string;
  ignoreNote: string;
}

interface Common {
  footerTransactional: string;
  footerCompany: string;
}

export interface EmailStrings {
  common: Common;
  magicLink: MagicLinkStrings;
}

export const emailStrings: Record<Locale, EmailStrings> = {
  en: {
    common: {
      footerTransactional:
        "You're receiving this because of activity on your account. We never include secrets or full card numbers in email.",
      footerCompany: "PrepKit",
    },
    magicLink: {
      subject: "Your sign-in link",
      preheader: "Tap to sign in.",
      heading: "Sign in",
      body: "Tap the button below to sign in. No login required beyond this link.",
      cta: "Sign in",
      ignoreNote: "Didn't request this? You can safely ignore this email.",
    },
  },
  es: {
    common: {
      footerTransactional:
        "Recibes este correo por actividad en tu cuenta. Nunca incluimos secretos ni números completos de tarjeta en el correo.",
      footerCompany: "PrepKit",
    },
    magicLink: {
      subject: "Tu enlace de inicio de sesión",
      preheader: "Toca para iniciar sesión.",
      heading: "Inicia sesión",
      body: "Toca el botón para iniciar sesión. No necesitas contraseña.",
      cta: "Iniciar sesión",
      ignoreNote: "¿No lo pediste? Puedes ignorar este correo con seguridad.",
    },
  },
  fr: {
    common: {
      footerTransactional:
        "Vous recevez ce message à la suite d'une activité sur votre compte. Nous n'incluons jamais de secrets ni de numéros de carte complets dans nos e-mails.",
      footerCompany: "PrepKit",
    },
    magicLink: {
      subject: "Votre lien de connexion",
      preheader: "Appuyez pour vous connecter.",
      heading: "Connexion",
      body: "Appuyez sur le bouton pour vous connecter. Aucun mot de passe requis.",
      cta: "Se connecter",
      ignoreNote: "Vous n'avez rien demandé ? Vous pouvez ignorer cet e-mail.",
    },
  },
  de: {
    common: {
      footerTransactional:
        "Sie erhalten diese E-Mail wegen einer Aktivität auf Ihrem Konto. Wir geben in E-Mails niemals Geheimnisse oder vollständige Kartennummern an.",
      footerCompany: "PrepKit",
    },
    magicLink: {
      subject: "Ihr Anmelde-Link",
      preheader: "Tippen Sie zum Anmelden.",
      heading: "Anmelden",
      body: "Tippen Sie auf die Schaltfläche, um sich anzumelden. Kein Passwort nötig.",
      cta: "Anmelden",
      ignoreNote:
        "Nicht angefordert? Sie können diese E-Mail bedenkenlos ignorieren.",
    },
  },
  ar: {
    common: {
      footerTransactional:
        "تتلقى هذه الرسالة بسبب نشاط على حسابك. لا نُدرج أسراراً أو أرقام بطاقات كاملة في البريد.",
      footerCompany: "PrepKit",
    },
    magicLink: {
      subject: "رابط تسجيل الدخول",
      preheader: "اضغط لتسجيل الدخول.",
      heading: "تسجيل الدخول",
      body: "اضغط الزر لتسجيل الدخول. لا حاجة لكلمة مرور.",
      cta: "تسجيل الدخول",
      ignoreNote: "لم تطلب ذلك؟ يمكنك تجاهل هذه الرسالة بأمان.",
    },
  },
  ru: {
    common: {
      footerTransactional:
        "Вы получаете это письмо из-за активности в вашем аккаунте. Мы никогда не указываем в письмах секреты или полные номера карт.",
      footerCompany: "PrepKit",
    },
    magicLink: {
      subject: "Ваша ссылка для входа",
      preheader: "Нажмите, чтобы войти.",
      heading: "Вход",
      body: "Нажмите кнопку, чтобы войти. Пароль не нужен.",
      cta: "Войти",
      ignoreNote: "Не запрашивали? Это письмо можно безопасно проигнорировать.",
    },
  },
  zh: {
    common: {
      footerTransactional:
        "您收到此邮件是因为您账户内的活动。我们绝不会在邮件中包含机密或完整卡号。",
      footerCompany: "PrepKit",
    },
    magicLink: {
      subject: "您的登录链接",
      preheader: "点击以登录。",
      heading: "登录",
      body: "点击按钮登录。无需密码。",
      cta: "登录",
      ignoreNote: "若非您本人发起,可以放心忽略此邮件。",
    },
  },
  ja: {
    common: {
      footerTransactional:
        "このメールはアカウントでの活動に伴いお送りしています。秘密情報やカード番号全体をメールに含めることはありません。",
      footerCompany: "PrepKit",
    },
    magicLink: {
      subject: "サインインリンク",
      preheader: "タップしてサインイン。",
      heading: "サインイン",
      body: "下のボタンからサインインしてください。パスワードは不要です。",
      cta: "サインイン",
      ignoreNote: "心当たりがない場合は、このメールを無視してかまいません。",
    },
  },
};

export function stringsFor(locale: Locale): EmailStrings {
  return emailStrings[locale] ?? emailStrings[defaultLocale];
}
