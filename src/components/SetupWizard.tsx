"use client";

import { useState, FormEvent } from "react";
import { BillingModel, Config, SessionCredentials, SetupWizardResult, SetupLoadProgress } from "@/lib/types";
import { DEFAULT_SURPLUS_PRICE_FACTORS } from "@/lib/config";
import BillingModelChoice from "@/components/BillingModelChoice";

interface SetupWizardProps {
  initialConfig: Config;
  /** Non-null while the first 12 months are being downloaded after setup */
  loadProgress: SetupLoadProgress | null;
  /** Saves config, logs in and loads history; resolves to an error message, or null on success */
  onComplete: (result: SetupWizardResult) => Promise<string | null>;
}

const STEP_TITLES = ["HEP prijava", "FusionSolar", "Solarni sustav"];
const HEP_STEP_INDEX = 0;
const SYSTEM_STEP_INDEX = 2;

/** Implicit form submission would reload the SPA — the form exists only for password managers */
function preventFormSubmit(event: FormEvent<HTMLFormElement>) {
  event.preventDefault();
}

export default function SetupWizard({ initialConfig, loadProgress, onComplete }: SetupWizardProps) {
  const [currentStepIndex, setCurrentStepIndex] = useState(HEP_STEP_INDEX);
  const [credentials, setCredentials] = useState<SessionCredentials>({
    hepUsername: "",
    hepPassword: "",
    fusionSolarUsername: "",
    fusionSolarPassword: "",
  });
  /* DEFAULTS carry the author's own meter and FusionSolar station — a new user
     must enter theirs, so those start empty instead of silently pointing elsewhere. */
  const [draftConfig, setDraftConfig] = useState<Config>({
    ...initialConfig,
    meter: "",
    fusionSolarStation: "",
  });
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [locationMessage, setLocationMessage] = useState("");

  const updateCredential = (key: keyof SessionCredentials, value: string) => {
    setCredentials((previous) => ({ ...previous, [key]: value }));
  };

  const updateField = <K extends keyof Config>(key: K, value: Config[K]) => {
    setDraftConfig((previous) => ({ ...previous, [key]: value }));
  };

  /* The buy-back factor follows the chosen model here; it can be fine-tuned later in Settings → Napredno */
  const handleBillingModelChange = (billingModel: BillingModel) => {
    setDraftConfig((previous) => ({
      ...previous,
      billingModel,
      surplusPriceFactor: DEFAULT_SURPLUS_PRICE_FACTORS[billingModel],
    }));
  };

  const isHepStepComplete =
    credentials.hepUsername.trim() !== "" &&
    credentials.hepPassword !== "" &&
    draftConfig.meter.trim() !== "";
  /* FusionSolar is optional, but a login without a station cannot fetch anything */
  const hasFusionSolarLogin = credentials.fusionSolarUsername.trim() !== "" && credentials.fusionSolarPassword !== "";
  const isFusionSolarStepComplete = !hasFusionSolarLogin || draftConfig.fusionSolarStation.trim() !== "";

  const goToNextStep = () => {
    setErrorMessage(null);
    setCurrentStepIndex((previous) => Math.min(previous + 1, SYSTEM_STEP_INDEX));
  };

  const goToPreviousStep = () => {
    setErrorMessage(null);
    setCurrentStepIndex((previous) => Math.max(previous - 1, HEP_STEP_INDEX));
  };

  const skipFusionSolar = () => {
    setCredentials((previous) => ({ ...previous, fusionSolarUsername: "", fusionSolarPassword: "" }));
    updateField("fusionSolarStation", "");
    goToNextStep();
  };

  const handleUseMyLocation = () => {
    if (!navigator.geolocation) {
      setLocationMessage("Preglednik ne podržava lokaciju.");
      return;
    }
    setLocationMessage("Određivanje lokacije...");
    navigator.geolocation.getCurrentPosition(
      (position) => {
        /* Three decimals (~100 m) is plenty for weather data */
        updateField("latitude", Math.round(position.coords.latitude * 1000) / 1000);
        updateField("longitude", Math.round(position.coords.longitude * 1000) / 1000);
        setLocationMessage("Lokacija postavljena.");
      },
      () => setLocationMessage("Lokacija nije dostupna — unesite ručno."),
    );
  };

  const handleFinish = async () => {
    setIsSubmitting(true);
    setErrorMessage(null);
    const trimmedCredentials: SessionCredentials = {
      ...credentials,
      hepUsername: credentials.hepUsername.trim(),
      fusionSolarUsername: credentials.fusionSolarUsername.trim(),
    };
    const finalConfig: Config = {
      ...draftConfig,
      meter: draftConfig.meter.trim(),
      fusionSolarStation: draftConfig.fusionSolarStation.trim(),
    };
    const failureMessage = await onComplete({ credentials: trimmedCredentials, config: finalConfig });
    setIsSubmitting(false);
    if (failureMessage) {
      /* Almost every failure here is a wrong HEP login or meter, so send the user back there */
      setErrorMessage(failureMessage);
      setCurrentStepIndex(HEP_STEP_INDEX);
    }
  };

  const sectionBox = "bg-surface-1 border border-border rounded-default p-4 mb-4 sm:p-6 sm:mb-6 md:p-8 md:mb-8";
  const sectionHeading = "font-mono text-xs font-semibold uppercase tracking-widest text-text-dim mb-4";
  const inputClasses = "bg-background border border-border rounded-sm px-3 py-2.5 text-text font-mono text-sm outline-none transition-all duration-150 w-full focus:border-amber focus:shadow-[0_0_0_2px_rgba(240,164,32,0.2)]";
  const labelClasses = "font-mono text-[0.65rem] font-medium uppercase tracking-wider text-text-dim";
  const fieldGroup = "flex flex-col gap-2";
  const hintClasses = "font-mono text-[0.6rem] text-text-dim mt-0.5";
  const noteText = "font-mono text-xs text-text-dim leading-normal mb-4";
  const primaryButton = "bg-amber text-background border-none rounded-sm px-6 py-2.5 font-body text-sm font-bold cursor-pointer transition-all duration-150 whitespace-nowrap hover:bg-[#f5b030] disabled:opacity-35 disabled:cursor-not-allowed";
  const secondaryButton = "bg-transparent border border-border text-text rounded-sm px-6 py-2.5 font-body text-sm font-bold cursor-pointer transition-all duration-150 whitespace-nowrap hover:border-amber hover:text-amber disabled:opacity-35 disabled:cursor-not-allowed";

  if (loadProgress) {
    const progressPercent = Math.round((loadProgress.completedMonths / loadProgress.totalMonths) * 100);
    return (
      <div className={sectionBox}>
        <h3 className={sectionHeading}>Učitavanje podataka</h3>
        <p className={noteText}>
          Dohvaćam zadnjih {loadProgress.totalMonths} mjeseci s HEP-a — {loadProgress.currentMonthLabel} ({loadProgress.completedMonths}/{loadProgress.totalMonths})
        </p>
        <div className="h-2 w-full bg-surface-2 rounded-sm overflow-hidden">
          <div className="h-full bg-amber transition-all duration-300" style={{ width: `${progressPercent}%` }} />
        </div>
      </div>
    );
  }

  const hepStep = (
    <>
      <p className={noteText}>
        Prijavite se podacima s mjerenje.hep.hr. Lozinka se ne sprema — preglednik je može zapamtiti umjesto vas.
      </p>
      <form className="grid gap-4 grid-cols-1 sm:grid-cols-3" onSubmit={preventFormSubmit}>
        <div className={fieldGroup}>
          <label className={labelClasses} htmlFor="setup-hep-username">Korisničko ime</label>
          <input id="setup-hep-username" name="username" className={inputClasses} type="text" value={credentials.hepUsername} onChange={(event) => updateCredential("hepUsername", event.target.value)} placeholder="mjerenje.hep.hr korisnik" autoComplete="username" />
        </div>
        <div className={fieldGroup}>
          <label className={labelClasses} htmlFor="setup-hep-password">Lozinka</label>
          <input id="setup-hep-password" name="password" className={inputClasses} type="password" value={credentials.hepPassword} onChange={(event) => updateCredential("hepPassword", event.target.value)} placeholder="mjerenje.hep.hr lozinka" autoComplete="current-password" />
        </div>
        <div className={fieldGroup}>
          <label className={labelClasses} htmlFor="setup-meter">Broj mjernog mjesta</label>
          <input id="setup-meter" className={inputClasses} type="text" inputMode="numeric" value={draftConfig.meter} onChange={(event) => updateField("meter", event.target.value)} placeholder="npr. 0600123456" />
          <span className={hintClasses}>Na računu za struju (OMM)</span>
        </div>
      </form>
    </>
  );

  const fusionSolarStep = (
    <>
      <p className={noteText}>
        Ako imate Huawei inverter, FusionSolar daje stvarnu proizvodnju i vlastitu potrošnju. Ovaj korak možete preskočiti.
      </p>
      <form className="grid gap-4 grid-cols-1 sm:grid-cols-2" onSubmit={preventFormSubmit}>
        <div className={fieldGroup}>
          <label className={labelClasses} htmlFor="setup-fs-username">Korisničko ime</label>
          <input id="setup-fs-username" name="username" className={inputClasses} type="text" value={credentials.fusionSolarUsername} onChange={(event) => updateCredential("fusionSolarUsername", event.target.value)} placeholder="FusionSolar email ili korisnik" autoComplete="username" />
        </div>
        <div className={fieldGroup}>
          <label className={labelClasses} htmlFor="setup-fs-password">Lozinka</label>
          <input id="setup-fs-password" name="password" className={inputClasses} type="password" value={credentials.fusionSolarPassword} onChange={(event) => updateCredential("fusionSolarPassword", event.target.value)} placeholder="FusionSolar lozinka" autoComplete="current-password" />
        </div>
        <div className={fieldGroup}>
          <label className={labelClasses} htmlFor="setup-fs-station">Station DN</label>
          <input id="setup-fs-station" className={inputClasses} type="text" value={draftConfig.fusionSolarStation} onChange={(event) => updateField("fusionSolarStation", event.target.value)} placeholder="NE=123456789" />
          <span className={hintClasses}>Iz URL-a stranice elektrane u FusionSolaru</span>
        </div>
        <div className={fieldGroup}>
          <label className={labelClasses} htmlFor="setup-fs-subdomain">Subdomena</label>
          <input id="setup-fs-subdomain" className={inputClasses} type="text" value={draftConfig.fusionSolarSubdomain} onChange={(event) => updateField("fusionSolarSubdomain", event.target.value)} placeholder="uni004eu5" />
          <span className={hintClasses}>Prefiks iz FusionSolar URL-a</span>
        </div>
      </form>
    </>
  );

  const systemStep = (
    <>
      <p className={noteText}>
        Snaga i cijena sustava koriste se za učinkovitost i povrat investicije, lokacija za vremensku prognozu, a datum priključenja određuje kako se obračunava račun.
      </p>
      <div className="grid gap-4 grid-cols-1 sm:grid-cols-2">
        <div className={fieldGroup}>
          <label className={labelClasses} htmlFor="setup-kwp">Instalirana snaga</label>
          <input id="setup-kwp" className={inputClasses} type="number" step="0.1" min="0" value={draftConfig.installedKwp || ""} onChange={(event) => updateField("installedKwp", parseFloat(event.target.value) || 0)} placeholder="npr. 10.8" />
          <span className={hintClasses}>kWp — ukupna vršna snaga panela</span>
        </div>
        <div className={fieldGroup}>
          <label className={labelClasses} htmlFor="setup-cost">Cijena sustava (s instalacijom)</label>
          <input id="setup-cost" className={inputClasses} type="number" step="100" min="0" value={draftConfig.systemCostEur || ""} onChange={(event) => updateField("systemCostEur", parseFloat(event.target.value) || 0)} placeholder="npr. 7500" />
          <span className={hintClasses}>€ — za ROI izračun, može i kasnije</span>
        </div>
        <div className={fieldGroup}>
          <label className={labelClasses} htmlFor="setup-latitude">Latitude</label>
          <input id="setup-latitude" className={inputClasses} type="number" step="0.001" value={draftConfig.latitude} onChange={(event) => updateField("latitude", parseFloat(event.target.value) || 0)} />
        </div>
        <div className={fieldGroup}>
          <label className={labelClasses} htmlFor="setup-longitude">Longitude</label>
          <input id="setup-longitude" className={inputClasses} type="number" step="0.001" value={draftConfig.longitude} onChange={(event) => updateField("longitude", parseFloat(event.target.value) || 0)} />
        </div>
      </div>
      <div className="flex items-center gap-3 mt-3 flex-wrap">
        <button type="button" className="font-mono text-xs text-amber border border-amber/30 rounded-sm px-4 py-2 hover:bg-amber/10 transition-colors cursor-pointer" onClick={handleUseMyLocation}>
          Koristi moju lokaciju
        </button>
        <span className={hintClasses}>{locationMessage}</span>
      </div>
      <div className="mt-6">
        <BillingModelChoice idPrefix="setup-billing" billingModel={draftConfig.billingModel} onBillingModelChange={handleBillingModelChange} />
      </div>
    </>
  );

  const stepContents = [hepStep, fusionSolarStep, systemStep];
  const currentStepContent = stepContents[currentStepIndex];

  const isFirstStep = currentStepIndex === HEP_STEP_INDEX;
  const isLastStep = currentStepIndex === SYSTEM_STEP_INDEX;
  const isFusionSolarStep = currentStepIndex === 1;

  const backButton = isFirstStep
    ? null
    : <button type="button" className={secondaryButton} onClick={goToPreviousStep} disabled={isSubmitting}>Natrag</button>;

  const skipButton = isFusionSolarStep
    ? <button type="button" className={secondaryButton} onClick={skipFusionSolar}>Preskoči</button>
    : null;

  const isCurrentStepComplete = [isHepStepComplete, isFusionSolarStepComplete, true][currentStepIndex];
  const finishLabel = isSubmitting ? "Prijava..." : "Završi i učitaj podatke";
  const forwardButton = isLastStep
    ? <button type="button" className={primaryButton} onClick={handleFinish} disabled={isSubmitting}>{finishLabel}</button>
    : <button type="button" className={primaryButton} onClick={goToNextStep} disabled={!isCurrentStepComplete}>Dalje</button>;

  const errorNotice = errorMessage
    ? <p className="font-mono text-xs text-red leading-normal mb-4">{errorMessage}</p>
    : null;

  const stepIndicator = STEP_TITLES.map((title, index) => {
    const isActive = index === currentStepIndex;
    const isDone = index < currentStepIndex;
    const stateClasses = (() => {
      if (isActive) return "border-amber text-amber";
      if (isDone) return "border-green text-green";
      return "border-border text-text-dim";
    })();
    return (
      <li key={title} className={`flex-1 border-t-2 pt-2 font-mono text-[0.65rem] uppercase tracking-wider ${stateClasses}`}>
        {index + 1}. {title}
      </li>
    );
  });

  return (
    <div className={sectionBox}>
      <h3 className={sectionHeading}>Dobrodošli — postavljanje u 3 koraka</h3>
      <ol className="flex gap-3 mb-6 list-none p-0">{stepIndicator}</ol>
      {errorNotice}
      {currentStepContent}
      <div className="flex gap-3 flex-wrap mt-6">
        {backButton}
        {skipButton}
        {forwardButton}
      </div>
    </div>
  );
}
