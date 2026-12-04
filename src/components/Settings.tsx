"use client";

import { useEffect, useId, useState, FormEvent } from "react";
import { BillingModel, Config, SessionCredentials, TariffPeriod } from "@/lib/types";
import { DEFAULTS, DEFAULT_SURPLUS_PRICE_FACTORS } from "@/lib/config";
import BillingModelChoice from "@/components/BillingModelChoice";
import DecimalInput from "@/components/DecimalInput";
import LocationPicker from "@/components/LocationPicker";
import SurplusPriceFactorField from "@/components/SurplusPriceFactorField";
import TariffPeriodEditor from "@/components/TariffPeriodEditor";
import TariffPriceFields, { NumericTariffKey, getEnergyFieldKeys, getNetworkFieldKeys, parseTariffModel } from "@/components/TariffPriceFields";
import {
  CHECKBOX_LABEL_CLASSES,
  DANGER_BUTTON_CLASSES,
  DETAILS_SUMMARY_CLASSES,
  FIELD_GROUP_CLASSES,
  HELP_TEXT_CLASSES,
  INPUT_CLASSES,
  LABEL_CLASSES,
  SECONDARY_BUTTON_CLASSES,
  SECTION_BOX_CLASSES,
  SECTION_HEADING_CLASSES,
} from "@/components/SettingsStyles";

interface SettingsProps {
  config: Config;
  credentials: SessionCredentials;
  onSave: (config: Config) => void;
  onReset: () => void;
  onCredentialsChange: (credentials: SessionCredentials) => void;
}

/* Long enough to batch a burst of keystrokes into one localStorage write,
   short enough that closing the tab right after typing rarely loses anything. */
const AUTO_SAVE_DELAY_MS = 500;
const SAVE_FEEDBACK_DURATION_MS = 2000;

const MAX_PANEL_TILT_DEGREES = 90;

/* Azimuth values follow the Open-Meteo convention the weather request uses:
   0° = south, negative = towards east, positive = towards west, 180° = north. */
const PANEL_AZIMUTH_OPTIONS: { label: string; azimuthDegrees: number }[] = [
  { label: "Jug", azimuthDegrees: 0 },
  { label: "Jugoistok", azimuthDegrees: -45 },
  { label: "Istok", azimuthDegrees: -90 },
  { label: "Jugozapad", azimuthDegrees: 45 },
  { label: "Zapad", azimuthDegrees: 90 },
  { label: "Sjeveroistok", azimuthDegrees: -135 },
  { label: "Sjeverozapad", azimuthDegrees: 135 },
  { label: "Sjever", azimuthDegrees: 180 },
];

const EAST_WEST_OPTION_VALUE = "east-west";
const EAST_FACE_AZIMUTH_DEGREES = -90;

/** Empty or unparseable text means "not set" (null), never 0° — a flat panel is a real answer */
function parsePanelTilt(text: string): number | null {
  if (text.trim() === "") return null;
  const tiltDegrees = Number(text.replace(",", "."));
  if (!Number.isFinite(tiltDegrees)) return null;
  return Math.min(MAX_PANEL_TILT_DEGREES, Math.max(0, tiltDegrees));
}

function parsePanelAzimuth(text: string): number | null {
  if (text === "") return null;
  const azimuthDegrees = Number(text);
  return Number.isFinite(azimuthDegrees) ? azimuthDegrees : null;
}

type SaveStatus = "idle" | "pending" | "saved";

const SAVE_STATUS_MESSAGES: Record<SaveStatus, string> = {
  idle: "Promjene se spremaju automatski",
  pending: "Spremanje…",
  saved: "Spremljeno \u2713",
};

/* The credential <form>s exist so password managers offer to save and fill the
   logins; a real submit (Enter key) would reload the SPA and wipe session state. */
function preventFormSubmit(event: FormEvent<HTMLFormElement>) {
  event.preventDefault();
}

export default function Settings({ config, credentials, onSave, onReset, onCredentialsChange }: SettingsProps) {
  const idPrefix = useId();
  const [localConfig, setLocalConfig] = useState<Config>({ ...config });
  /* True only for user edits — re-seeding from props must not trigger a save,
     otherwise every save would re-seed and schedule another save forever. */
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [isShowingSavedFeedback, setIsShowingSavedFeedback] = useState(false);
  const [isConfirmingReset, setIsConfirmingReset] = useState(false);

  /* Re-seed the editable copy when the saved config changes (e.g. a fresh token
     was stored during analysis). Adjusting state during render is React's
     documented pattern for this — an effect would render once with stale fields. */
  const [syncedConfig, setSyncedConfig] = useState<Config>(config);
  if (syncedConfig !== config) {
    setSyncedConfig(config);
    setLocalConfig({ ...config });
    setHasUnsavedChanges(false);
  }

  useEffect(() => {
    if (!hasUnsavedChanges) return;
    const saveTimer = setTimeout(() => {
      onSave(localConfig);
      setHasUnsavedChanges(false);
      setIsShowingSavedFeedback(true);
    }, AUTO_SAVE_DELAY_MS);
    return () => clearTimeout(saveTimer);
  }, [hasUnsavedChanges, localConfig, onSave]);

  useEffect(() => {
    if (!isShowingSavedFeedback) return;
    const feedbackTimer = setTimeout(() => setIsShowingSavedFeedback(false), SAVE_FEEDBACK_DURATION_MS);
    return () => clearTimeout(feedbackTimer);
  }, [isShowingSavedFeedback]);

  const updateConfig = (updater: (previous: Config) => Config) => {
    setLocalConfig(updater);
    setHasUnsavedChanges(true);
  };

  const updateField = <K extends keyof Config>(key: K, value: Config[K]) => {
    updateConfig((previous) => ({ ...previous, [key]: value }));
  };

  const panelAzimuthOptions = PANEL_AZIMUTH_OPTIONS.map((option) => (
    <option key={option.azimuthDegrees} value={option.azimuthDegrees}>{option.label}</option>
  ));

  const panelDirectionValue = localConfig.isPanelArrayEastWest
    ? EAST_WEST_OPTION_VALUE
    : String(localConfig.panelAzimuthDegrees ?? "");

  /* East–west is two roof faces, not a compass direction, so it is stored as its
     own flag; the azimuth then only records one of the two faces. */
  const handlePanelDirectionChange = (optionValue: string) => {
    const isEastWest = optionValue === EAST_WEST_OPTION_VALUE;
    updateConfig((previous) => ({
      ...previous,
      isPanelArrayEastWest: isEastWest,
      panelAzimuthDegrees: isEastWest ? EAST_FACE_AZIMUTH_DEGREES : parsePanelAzimuth(optionValue),
    }));
  };

  const updateTariffPrice = (key: NumericTariffKey, value: number) => {
    updateField(key, value);
  };

  /* The two models have different typical buy-back prices, so switching resets the
     factor to the new model's default instead of silently keeping the old one. */
  const handleBillingModelChange = (billingModel: BillingModel) => {
    updateConfig((previous) => ({
      ...previous,
      billingModel,
      surplusPriceFactor: DEFAULT_SURPLUS_PRICE_FACTORS[billingModel],
    }));
  };

  const handleLocationChange = (latitude: number, longitude: number) => {
    updateConfig((previous) => ({ ...previous, latitude, longitude }));
  };

  const updateCredential = <K extends keyof SessionCredentials>(key: K, value: string) => {
    onCredentialsChange({ ...credentials, [key]: value });
  };

  const handleConfirmReset = () => {
    onReset();
    setIsConfirmingReset(false);
    setIsShowingSavedFeedback(true);
  };

  const updatePeriodField = <K extends keyof TariffPeriod>(index: number, key: K, value: TariffPeriod[K]) => {
    updateConfig((previous) => {
      const updated = [...previous.tariffHistory];
      updated[index] = { ...updated[index], [key]: value };
      return { ...previous, tariffHistory: updated };
    });
  };

  const handleDeletePeriod = (index: number) => {
    updateConfig((previous) => ({
      ...previous,
      tariffHistory: previous.tariffHistory.filter((_, periodIndex) => periodIndex !== index),
    }));
  };

  const handleAddPeriod = () => {
    const newPeriod: TariffPeriod = {
      validFrom: new Date().toISOString().slice(0, 10),
      label: "",
      tariffModel: localConfig.tariffModel,
      /* A household does not change billing model with a price change, so a new period starts on the current one */
      billingModel: localConfig.billingModel,
      surplusPriceFactor: localConfig.surplusPriceFactor,
      energyPriceSingleTariff: DEFAULTS.energyPriceSingleTariff,
      energyPriceHighTariff: DEFAULTS.energyPriceHighTariff,
      energyPriceLowTariff: DEFAULTS.energyPriceLowTariff,
      supplyFee: DEFAULTS.supplyFee,
      distributionSingleTariff: DEFAULTS.distributionSingleTariff,
      distributionHighTariff: DEFAULTS.distributionHighTariff,
      distributionLowTariff: DEFAULTS.distributionLowTariff,
      transmissionSingleTariff: DEFAULTS.transmissionSingleTariff,
      transmissionHighTariff: DEFAULTS.transmissionHighTariff,
      transmissionLowTariff: DEFAULTS.transmissionLowTariff,
      meteringFee: DEFAULTS.meteringFee,
      solidarityRate: DEFAULTS.solidarityRate,
      solidarityDiscount: DEFAULTS.solidarityDiscount,
      renewableEnergyRate: DEFAULTS.renewableEnergyRate,
      vatRate: DEFAULTS.vatRate,
    };
    updateConfig((previous) => ({
      ...previous,
      tariffHistory: [...previous.tariffHistory, newPeriod].sort((a, b) => a.validFrom.localeCompare(b.validFrom)),
    }));
  };

  const isSingleTariff = localConfig.tariffModel === "single";
  const fieldId = (name: string) => `${idPrefix}-${name}`;
  /* Local alias kept so the credential inputs below stay untouched by this refactor */
  const inputClasses = INPUT_CLASSES;

  const saveStatus = ((): SaveStatus => {
    if (hasUnsavedChanges) return "pending";
    if (isShowingSavedFeedback) return "saved";
    return "idle";
  })();

  /* VT/NT hours only matter on the dual tariff, where they decide which price applies */
  const tariffHoursNote = isSingleTariff ? null : (
    <p className={HELP_TEXT_CLASSES}>Viša tarifa (VT): zimi 07–21 h, ljeti 08–22 h. Niža tarifa (NT): ostatak dana.</p>
  );

  const tariffPeriodEditors = localConfig.tariffHistory.map((period, index) => (
    <TariffPeriodEditor
      key={index}
      idPrefix={fieldId(`period-${index}`)}
      period={period}
      periodNumber={index + 1}
      onFieldChange={(key, value) => updatePeriodField(index, key, value)}
      onDelete={() => handleDeletePeriod(index)}
    />
  ));

  const resetControls = isConfirmingReset ? (
    <div className="flex gap-3 flex-wrap items-center" role="group" aria-label="Potvrda vraćanja zadanih postavki">
      <span className="font-mono text-xs text-text">Sve postavke i povijest cijena bit će vraćene na zadano.</span>
      <button type="button" className={DANGER_BUTTON_CLASSES} onClick={handleConfirmReset}>Potvrdi vraćanje</button>
      <button type="button" className={SECONDARY_BUTTON_CLASSES} onClick={() => setIsConfirmingReset(false)}>Odustani</button>
    </div>
  ) : (
    <button
      type="button"
      className="bg-transparent border border-border text-text rounded-sm px-6 py-2.5 min-h-10 font-body text-sm font-bold cursor-pointer transition-all duration-150 whitespace-nowrap hover:border-amber hover:text-amber hover:bg-transparent"
      onClick={() => setIsConfirmingReset(true)}
    >
      Vrati zadano
    </button>
  );

  return (
    <>
      <div className={SECTION_BOX_CLASSES}>
        <h3 className={SECTION_HEADING_CLASSES}>HEP Mjerenja</h3>
        <form className="grid gap-4 grid-cols-1 sm:grid-cols-3" onSubmit={preventFormSubmit}>
          <div className={FIELD_GROUP_CLASSES}>
            <label htmlFor={fieldId("hep-username")} className={LABEL_CLASSES}>Korisničko ime</label>
            <input id={fieldId("hep-username")} className={inputClasses} type="text" value={credentials.hepUsername} onChange={(e) => updateCredential("hepUsername", e.target.value)} placeholder="mjerenje.hep.hr korisnik" name="username" autoComplete="username" />
          </div>
          <div className={FIELD_GROUP_CLASSES}>
            <label htmlFor={fieldId("hep-password")} className={LABEL_CLASSES}>Lozinka</label>
            <input id={fieldId("hep-password")} className={inputClasses} type="password" value={credentials.hepPassword} onChange={(e) => updateCredential("hepPassword", e.target.value)} placeholder="mjerenje.hep.hr lozinka" name="password" autoComplete="current-password" />
          </div>
          <div className={FIELD_GROUP_CLASSES}>
            <label htmlFor={fieldId("meter")} className={LABEL_CLASSES}>Broj mjernog mjesta</label>
            <input id={fieldId("meter")} className={INPUT_CLASSES} type="text" value={localConfig.meter} onChange={(e) => updateField("meter", e.target.value)} aria-describedby={fieldId("meter-help")} />
            <span id={fieldId("meter-help")} className={HELP_TEXT_CLASSES}>Nalazi se na računu za struju i na mjerenje.hep.hr</span>
          </div>
        </form>
        <p className={`${HELP_TEXT_CLASSES} mt-3`}>Korisničko ime i lozinka ne spremaju se — vrijede samo dok je kartica otvorena.</p>
        <details className="mt-3">
          <summary className={DETAILS_SUMMARY_CLASSES}>Ručni Bearer token (alternativa)</summary>
          <div className="mt-2 flex flex-col gap-2">
            <label htmlFor={fieldId("hep-token")} className={LABEL_CLASSES}>Bearer token</label>
            <input id={fieldId("hep-token")} className={INPUT_CLASSES} type="password" value={localConfig.token} onChange={(e) => updateField("token", e.target.value)} placeholder="HEP API token..." autoComplete="off" aria-describedby={fieldId("hep-token-help")} />
            <span id={fieldId("hep-token-help")} className={HELP_TEXT_CLASSES}>Koristite ako auto-prijava ne radi</span>
          </div>
        </details>
      </div>

      <div className={SECTION_BOX_CLASSES}>
        <h3 className={SECTION_HEADING_CLASSES}>FusionSolar (Huawei)</h3>
        <form className="grid gap-4 grid-cols-1 sm:grid-cols-2" onSubmit={preventFormSubmit}>
          <div className={FIELD_GROUP_CLASSES}>
            <label htmlFor={fieldId("fs-username")} className={LABEL_CLASSES}>Korisničko ime</label>
            <input id={fieldId("fs-username")} className={inputClasses} type="text" value={credentials.fusionSolarUsername} onChange={(e) => updateCredential("fusionSolarUsername", e.target.value)} placeholder="FusionSolar email ili korisnik" name="username" autoComplete="username" />
          </div>
          <div className={FIELD_GROUP_CLASSES}>
            <label htmlFor={fieldId("fs-password")} className={LABEL_CLASSES}>Lozinka</label>
            <input id={fieldId("fs-password")} className={inputClasses} type="password" value={credentials.fusionSolarPassword} onChange={(e) => updateCredential("fusionSolarPassword", e.target.value)} placeholder="FusionSolar lozinka" name="password" autoComplete="current-password" />
          </div>
          <div className={FIELD_GROUP_CLASSES}>
            <label htmlFor={fieldId("fs-station")} className={LABEL_CLASSES}>Oznaka elektrane (Station DN)</label>
            <input id={fieldId("fs-station")} className={INPUT_CLASSES} type="text" value={localConfig.fusionSolarStation} onChange={(e) => updateField("fusionSolarStation", e.target.value)} placeholder="NE=123456789" aria-describedby={fieldId("fs-station-help")} />
            {/* FusionSolar login does not return the station list, so the DN cannot be auto-detected here */}
            <span id={fieldId("fs-station-help")} className={HELP_TEXT_CLASSES}>
              Prijavite se na FusionSolar web i otvorite svoju elektranu — adresa stranice sadrži dio „NE=…“ (npr. NE=123456789). Kopirajte ga zajedno s „NE=“.
            </span>
          </div>
          <div className={FIELD_GROUP_CLASSES}>
            <label htmlFor={fieldId("fs-subdomain")} className={LABEL_CLASSES}>Subdomena</label>
            <input id={fieldId("fs-subdomain")} className={INPUT_CLASSES} type="text" value={localConfig.fusionSolarSubdomain} onChange={(e) => updateField("fusionSolarSubdomain", e.target.value)} placeholder="uni004eu5" aria-describedby={fieldId("fs-subdomain-help")} />
            <span id={fieldId("fs-subdomain-help")} className={HELP_TEXT_CLASSES}>Prvi dio adrese nakon prijave, npr. uni004eu5 iz uni004eu5.fusionsolar.huawei.com</span>
          </div>
        </form>
        <details className="mt-3">
          <summary className={DETAILS_SUMMARY_CLASSES}>Ručni cookie (alternativa)</summary>
          <div className="mt-2 flex flex-col gap-2">
            <label htmlFor={fieldId("fs-cookie")} className={LABEL_CLASSES}>Cookie</label>
            <textarea id={fieldId("fs-cookie")} className={INPUT_CLASSES} rows={2} value={localConfig.fusionSolarCookie} onChange={(e) => updateField("fusionSolarCookie", e.target.value)} placeholder="JSESSIONID=...;HWWAFSESID=...;SSO_TGC_=..." aria-describedby={fieldId("fs-cookie-help")} />
            <span id={fieldId("fs-cookie-help")} className={HELP_TEXT_CLASSES}>Koristite ako auto-prijava ne radi</span>
          </div>
        </details>
      </div>

      <div className={SECTION_BOX_CLASSES}>
        <h3 className={SECTION_HEADING_CLASSES}>AI Asistent (OpenRouter)</h3>
        <div className="grid gap-4 grid-cols-1 sm:grid-cols-2">
          <div className={FIELD_GROUP_CLASSES}>
            <label htmlFor={fieldId("openrouter-key")} className={LABEL_CLASSES}>API ključ</label>
            <input
              id={fieldId("openrouter-key")}
              className={INPUT_CLASSES}
              type="password"
              value={localConfig.openRouterApiKey}
              onChange={(e) => updateField("openRouterApiKey", e.target.value)}
              placeholder="sk-or-v1-..."
              autoComplete="off"
              aria-describedby={fieldId("openrouter-key-help")}
            />
            <span id={fieldId("openrouter-key-help")} className={HELP_TEXT_CLASSES}>Kreirajte ključ na openrouter.ai/keys</span>
          </div>
          <div className={FIELD_GROUP_CLASSES}>
            <label htmlFor={fieldId("openrouter-model")} className={LABEL_CLASSES}>Model</label>
            <input
              id={fieldId("openrouter-model")}
              className={INPUT_CLASSES}
              type="text"
              list={fieldId("openrouter-model-suggestions")}
              value={localConfig.openRouterModel}
              onChange={(e) => updateField("openRouterModel", e.target.value)}
              placeholder="anthropic/claude-sonnet-4.5"
              aria-describedby={fieldId("openrouter-model-help")}
            />
            <datalist id={fieldId("openrouter-model-suggestions")}>
              <option value="anthropic/claude-sonnet-4.5" />
              <option value="anthropic/claude-haiku-4.5" />
              <option value="openai/gpt-4o-mini" />
              <option value="google/gemini-2.5-flash" />
              <option value="deepseek/deepseek-chat" />
            </datalist>
            <span id={fieldId("openrouter-model-help")} className={HELP_TEXT_CLASSES}>OpenRouter model ID — bilo koji model s openrouter.ai/models</span>
          </div>
        </div>
      </div>

      <div className={SECTION_BOX_CLASSES}>
        <h3 className={SECTION_HEADING_CLASSES}>Solarni sustav</h3>
        <div className="grid gap-4 grid-cols-1 sm:grid-cols-2">
          <div className={FIELD_GROUP_CLASSES}>
            <label htmlFor={fieldId("installed-kwp")} className={LABEL_CLASSES}>Instalirana snaga (kWp)</label>
            <DecimalInput
              id={fieldId("installed-kwp")}
              className={INPUT_CLASSES}
              value={localConfig.installedKwp}
              onValueChange={(value) => updateField("installedKwp", value)}
              placeholder="npr. 10.8"
              isZeroShownEmpty
              describedById={fieldId("installed-kwp-help")}
            />
            <span id={fieldId("installed-kwp-help")} className={HELP_TEXT_CLASSES}>Ukupna vršna snaga panela</span>
          </div>
          <div className={FIELD_GROUP_CLASSES}>
            <label htmlFor={fieldId("system-cost")} className={LABEL_CLASSES}>Cijena sustava s instalacijom (€)</label>
            <DecimalInput
              id={fieldId("system-cost")}
              className={INPUT_CLASSES}
              value={localConfig.systemCostEur}
              onValueChange={(value) => updateField("systemCostEur", value)}
              placeholder="npr. 7500"
              isZeroShownEmpty
              describedById={fieldId("system-cost-help")}
            />
            <span id={fieldId("system-cost-help")} className={HELP_TEXT_CLASSES}>Ukupna investicija za izračun povrata (ROI)</span>
          </div>
          <div className={FIELD_GROUP_CLASSES}>
            <label htmlFor={fieldId("installation-date")} className={LABEL_CLASSES}>Datum instalacije</label>
            <input
              id={fieldId("installation-date")}
              className={INPUT_CLASSES}
              type="date"
              value={localConfig.installationDate}
              onChange={(e) => updateField("installationDate", e.target.value)}
              aria-describedby={fieldId("installation-date-help")}
            />
            <span id={fieldId("installation-date-help")} className={HELP_TEXT_CLASSES}>Za praćenje napretka otplate</span>
          </div>
          <div className={FIELD_GROUP_CLASSES}>
            <label htmlFor={fieldId("panel-tilt")} className={LABEL_CLASSES}>Nagib panela (°)</label>
            <input
              id={fieldId("panel-tilt")}
              className={INPUT_CLASSES}
              type="number"
              inputMode="decimal"
              min={0}
              max={MAX_PANEL_TILT_DEGREES}
              step={1}
              value={localConfig.panelTiltDegrees ?? ""}
              onChange={(event) => updateField("panelTiltDegrees", parsePanelTilt(event.target.value))}
              placeholder="nije postavljeno"
              aria-describedby={fieldId("panel-tilt-help")}
            />
            <span id={fieldId("panel-tilt-help")} className={HELP_TEXT_CLASSES}>0° = vodoravno, 90° = okomito; tipičan kosi krov 25–35°</span>
          </div>
          <div className={FIELD_GROUP_CLASSES}>
            <label htmlFor={fieldId("panel-azimuth")} className={LABEL_CLASSES}>Orijentacija panela</label>
            <select
              id={fieldId("panel-azimuth")}
              className={INPUT_CLASSES}
              value={panelDirectionValue}
              onChange={(event) => handlePanelDirectionChange(event.target.value)}
              aria-describedby={fieldId("panel-azimuth-help")}
            >
              <option value="">Nije postavljeno</option>
              {panelAzimuthOptions}
              <option value={EAST_WEST_OPTION_VALUE}>Istok–zapad (paneli na obje strane krova)</option>
            </select>
            <span id={fieldId("panel-azimuth-help")} className={HELP_TEXT_CLASSES}>Strana svijeta prema kojoj paneli gledaju — s nagibom omogućuje ocjenu učinkovitosti</span>
          </div>
        </div>
        <div className="mt-4">
          <LocationPicker idPrefix={fieldId("location")} latitude={localConfig.latitude} longitude={localConfig.longitude} onLocationChange={handleLocationChange} />
        </div>
      </div>

      <div className={SECTION_BOX_CLASSES}>
        <h3 className={SECTION_HEADING_CLASSES}>Tarifni model</h3>
        <div className={`${FIELD_GROUP_CLASSES} sm:max-w-sm`}>
          <label htmlFor={fieldId("tariff-model")} className={LABEL_CLASSES}>Model</label>
          <select id={fieldId("tariff-model")} className={INPUT_CLASSES} value={localConfig.tariffModel} onChange={(e) => updateField("tariffModel", parseTariffModel(e.target.value))}>
            <option value="single">HEPI Plavi (jednotarifni)</option>
            <option value="dual">HEPI Bijeli (dvotarifni)</option>
          </select>
        </div>
        <div className="mt-4">
          <BillingModelChoice idPrefix={fieldId("billing")} billingModel={localConfig.billingModel} onBillingModelChange={handleBillingModelChange} />
        </div>
        <div className="mt-2 flex flex-col gap-1">
          {tariffHoursNote}
          <p className={HELP_TEXT_CLASSES}>
            Cijene i naknade unaprijed su popunjene prema HEP-ovom računu. Promijenite ih pod „Napredno“ samo ako se razlikuju od vašeg računa.
          </p>
        </div>

        <details className="mt-4 border-t border-border pt-2">
          <summary className={DETAILS_SUMMARY_CLASSES}>Napredno — cijene, otkup, naknade i povijest cijena</summary>
          <div className="flex flex-col gap-6 mt-4">
            <section className="flex flex-col gap-4">
              <h4 className={LABEL_CLASSES}>Cijena energije (bez PDV-a)</h4>
              <TariffPriceFields idPrefix={fieldId("energy")} prices={localConfig} fieldKeys={getEnergyFieldKeys(localConfig.tariffModel)} onFieldChange={updateTariffPrice} />
              <SurplusPriceFactorField
                idPrefix={fieldId("main")}
                billingModel={localConfig.billingModel}
                surplusPriceFactor={localConfig.surplusPriceFactor}
                onSurplusPriceFactorChange={(surplusPriceFactor) => updateField("surplusPriceFactor", surplusPriceFactor)}
              />
            </section>

            <section className="flex flex-col gap-4">
              <h4 className={LABEL_CLASSES}>Mreža i naknade (bez PDV-a)</h4>
              <TariffPriceFields idPrefix={fieldId("network")} prices={localConfig} fieldKeys={getNetworkFieldKeys(localConfig.tariffModel)} onFieldChange={updateTariffPrice} />
              <label className={CHECKBOX_LABEL_CLASSES}>
                <input type="checkbox" className="size-4" checked={localConfig.solidarityDiscount} onChange={(e) => updateField("solidarityDiscount", e.target.checked)} />
                Oslobođenje od solidarne naknade
              </label>
              <p className={HELP_TEXT_CLASSES}>Uključite ako solidarna naknada na vašem računu iznosi 0 €.</p>
            </section>

            <section className="flex flex-col gap-4">
              <h4 className={LABEL_CLASSES}>Povijest cijena</h4>
              <p className={HELP_TEXT_CLASSES}>
                Dodajte periode s različitim cijenama. Za mjesece bez definiranog perioda koriste se cijene iznad.
              </p>
              <div>{tariffPeriodEditors}</div>
              <div>
                <button type="button" className={SECONDARY_BUTTON_CLASSES} onClick={handleAddPeriod}>
                  + Dodaj period
                </button>
              </div>
            </section>
          </div>
        </details>
      </div>

      <div className="flex gap-4 flex-wrap items-center justify-between mt-4 sm:mt-6">
        <span className="font-mono text-xs text-text-dim" role="status" aria-live="polite">{SAVE_STATUS_MESSAGES[saveStatus]}</span>
        {resetControls}
      </div>
    </>
  );
}
