/**
 * Turns raw HEP / FusionSolar failures into plain Croatian messages with a next step.
 *
 * The proxy routes forward upstream errors almost verbatim ("HEP R: 405: <html…",
 * "Korak 3: odgovor nije JSON…", failCode 305). Those are useful when debugging
 * but mean nothing to someone who just wants their solar numbers, so the UI shows
 * `message` + `action` and keeps `detail` tucked away for anyone who needs it.
 */

/** Which call failed — the same HTTP status means different things per source */
export type ErrorSource = "hep-login" | "hep-data" | "fs-login" | "fs-data";

/** Next step offered next to the message; null when there is nothing useful to do */
export type StatusActionKind = "open-settings" | "retry";

export interface FriendlyError {
  message: string;
  action: StatusActionKind | null;
  /** Original technical text, shown only on demand */
  detail: string;
}

/** What the Dashboard status line shows; `cls` picks the colour (err / ok / cached) */
export interface StatusMessage {
  text: string;
  cls: string;
  action?: StatusActionKind | null;
  detail?: string;
  /** Secondary problem that did not stop the analysis (e.g. FusionSolar down, HEP fine) */
  warning?: FriendlyError | null;
}

/** Status-line form of a failure */
export function toErrorStatus(friendlyError: FriendlyError): StatusMessage {
  return {
    text: friendlyError.message,
    cls: "err",
    action: friendlyError.action,
    detail: friendlyError.detail,
  };
}

export const STATUS_ACTION_LABELS: Record<StatusActionKind, string> = {
  "open-settings": "Otvori Postavke",
  retry: "Pokušaj ponovno",
};

/**
 * HTTP failure that keeps its status code, so classification does not have to
 * fish the number back out of a formatted message string.
 */
export class HttpStatusError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "HttpStatusError";
    this.status = status;
  }
}

/** HEP's own wording for rejected credentials (e.g. "Neispravni podaci prijave") */
const HEP_BAD_CREDENTIALS_PATTERN = /neispravn|pogrešn|invalid|incorrect|password|lozink/i;

/** Browser fetch failures and Node's undici "fetch failed" both mean no connection */
const NETWORK_FAILURE_PATTERN = /failed to fetch|fetch failed|networkerror|network request failed|load failed|econn|enotfound|etimedout/i;

/* FusionSolar answers 200 with failCode 302/305/407 when the session cookie is
   dead; the /api/fs proxy turns a 302 redirect to the login page into a 401. */
const FUSION_SOLAR_SESSION_PATTERN = /session expired|sesija|failcode (302|305|407)/i;

const FUSION_SOLAR_CAPTCHA_PATTERN = /captcha/i;

function isNetworkFailure(detail: string): boolean {
  return NETWORK_FAILURE_PATTERN.test(detail);
}

/** A caught value is `unknown` — narrow it instead of asserting it is an Error */
function toDetailText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function extractStatus(error: unknown, explicitStatus: number | undefined): number | undefined {
  if (explicitStatus !== undefined) return explicitStatus;
  if (error instanceof HttpStatusError) return error.status;
  return undefined;
}

function describeHepLogin(status: number | undefined, detail: string): FriendlyError {
  /* HEP rejects bad credentials with 400 + "Neispravni podaci prijave" */
  const isRejectedCredentials =
    status === 400 || status === 401 || status === 403 || HEP_BAD_CREDENTIALS_PATTERN.test(detail);
  if (isRejectedCredentials) {
    return {
      message: "HEP nije prihvatio korisničko ime ili lozinku. Provjerite podatke u Postavkama.",
      action: "open-settings",
      detail,
    };
  }
  if (status === 404 || status === 405) {
    return {
      message: "HEP je promijenio adresu prijave. Aplikaciju treba ažurirati — pokušajte kasnije.",
      action: null,
      detail,
    };
  }
  return {
    message: "Prijava na HEP trenutno ne radi. Pokušajte ponovno za nekoliko minuta.",
    action: "retry",
    detail,
  };
}

function describeHepData(status: number | undefined, detail: string): FriendlyError {
  if (status === 401 || status === 403) {
    return {
      message: "HEP prijava je istekla. Upišite korisničke podatke ili novi token u Postavkama.",
      action: "open-settings",
      detail,
    };
  }
  /* 404/405 means HEP moved or retired the endpoint (it happened with /v1) */
  if (status === 404 || status === 405) {
    return {
      message: "HEP je promijenio način dohvata podataka. Aplikaciju treba ažurirati — pokušajte kasnije.",
      action: null,
      detail,
    };
  }
  return {
    message: "HEP trenutno ne vraća podatke. Pokušajte ponovno za nekoliko minuta.",
    action: "retry",
    detail,
  };
}

function describeFusionSolarLogin(detail: string): FriendlyError {
  if (FUSION_SOLAR_CAPTCHA_PATTERN.test(detail)) {
    return {
      message: "FusionSolar traži CAPTCHA provjeru. Prijavite se jednom na web stranici FusionSolara ili upišite cookie ručno u Postavkama.",
      action: "open-settings",
      detail,
    };
  }
  return {
    message: "Prijava na FusionSolar nije uspjela. Provjerite korisničko ime, lozinku i poddomenu u Postavkama.",
    action: "open-settings",
    detail,
  };
}

function describeFusionSolarData(status: number | undefined, detail: string): FriendlyError {
  const isSessionExpired = status === 401 || FUSION_SOLAR_SESSION_PATTERN.test(detail);
  if (isSessionExpired) {
    return {
      message: "FusionSolar sesija je istekla. Upišite podatke za prijavu ili novi cookie u Postavkama.",
      action: "open-settings",
      detail,
    };
  }
  return {
    message: "FusionSolar trenutno ne vraća podatke.",
    action: "retry",
    detail,
  };
}

export interface DescribeErrorOptions {
  /** HTTP status when the caller has it but the error object does not carry it */
  status?: number;
}

/** Map any failure from one of the upstream calls to a user-facing message */
export function describeError(
  source: ErrorSource,
  error: unknown,
  options: DescribeErrorOptions = {}
): FriendlyError {
  const detail = toDetailText(error);
  const status = extractStatus(error, options.status);

  /* No connection and rate limiting look the same from every source. Status 502
     alone is not proof of a network failure: fs-login reports every failed step
     (CAPTCHA included) as 502, so only the error text decides. */
  if (isNetworkFailure(detail)) {
    return {
      message: "Nema veze s poslužiteljem. Provjerite internetsku vezu i pokušajte ponovno.",
      action: "retry",
      detail,
    };
  }
  if (status === 429) {
    return {
      message: "Previše zahtjeva u kratkom vremenu. Pričekajte minutu pa pokušajte ponovno.",
      action: "retry",
      detail,
    };
  }

  if (source === "hep-login") return describeHepLogin(status, detail);
  if (source === "hep-data") return describeHepData(status, detail);
  if (source === "fs-login") return describeFusionSolarLogin(detail);
  return describeFusionSolarData(status, detail);
}

/** Clean run, but HEP has no meter records for that month (before installation, future) */
export function describeNoDataForMonth(monthLabel: string): FriendlyError {
  return {
    message: `Nema podataka za ${monthLabel}. HEP još nema očitanja za taj mjesec ili elektrana tada nije radila.`,
    action: null,
    detail: "",
  };
}

/** No HEP credentials and no manual token — the only fix is in Settings */
export function describeMissingHepCredentials(): FriendlyError {
  return {
    message: "Za dohvat podataka upišite HEP korisničko ime i lozinku (ili token) u Postavkama.",
    action: "open-settings",
    detail: "",
  };
}

/**
 * No valid token and no session credentials: cached data stays on screen, so this
 * is an invitation rather than an error — the status line shows it in a neutral colour.
 */
export function describeSignInNeeded(): StatusMessage {
  return { text: "Prijavite se za nove podatke", cls: "", action: "open-settings" };
}

/** A background refresh failed without a recorded cause while older data is still shown */
export function describeBackgroundSyncFailure(): FriendlyError {
  return {
    message: "Osvježavanje nije uspjelo — prikazani su ranije spremljeni podaci.",
    action: "retry",
    detail: "",
  };
}

/**
 * Text for YearlyOverview, which only learns "auth-error" from its loader —
 * the full cause is already shown on the Dashboard status line.
 */
export const YEARLY_AUTH_ERROR_MESSAGE =
  "Prijava na HEP nije uspjela. Provjerite korisničke podatke u Postavkama.";

/** Unexpected exception while (re)loading a month from the yearly view */
export function describeYearlyLoadFailure(monthLabels: string): string {
  return `Učitavanje nije uspjelo za: ${monthLabels}. Pokušajte ponovno za nekoliko minuta.`;
}

/** FusionSolar answered fine but has no production days — usually a wrong station ID */
export function describeFusionSolarNoData(): FriendlyError {
  return {
    message: "FusionSolar nije vratio proizvodnju za ovaj mjesec. Provjerite ID elektrane u Postavkama.",
    action: "open-settings",
    detail: "",
  };
}
