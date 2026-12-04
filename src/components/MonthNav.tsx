"use client";

import { ChangeEvent } from "react";
import { MonthSelection } from "@/lib/types";
import { MONTH_NAMES } from "@/lib/config";
import { fromMonthIndex, toMonthIndex } from "@/lib/navigation";

interface MonthNavProps {
  monthList: MonthSelection[];
  selectedMonth: MonthSelection;
  onPickMonth: (month: MonthSelection) => void;
  onShiftMonth: (direction: -1 | 1) => void;
}

interface MonthStepButtonProps {
  direction: -1 | 1;
  className: string;
  onShiftMonth: (direction: -1 | 1) => void;
}

/* The phone row has room for the full name; the desktop row keeps the short MONTH_NAMES */
const FULL_MONTH_NAMES = [
  "", "Siječanj", "Veljača", "Ožujak", "Travanj", "Svibanj", "Lipanj",
  "Srpanj", "Kolovoz", "Rujan", "Listopad", "Studeni", "Prosinac",
];

/* Three years back is enough to compare seasons; older months stay reachable with the arrows */
const PHONE_PICKER_MONTH_COUNT = 36;

const DESKTOP_BUTTON_CLASS = "tap-target font-mono py-1.5 px-2.5 rounded-sm border border-border bg-transparent text-text cursor-pointer transition-all duration-150 whitespace-nowrap hover:border-amber hover:text-amber";
const PHONE_STEP_BUTTON_CLASS = "flex items-center justify-center w-12 h-11 shrink-0 bg-transparent text-text text-xl font-bold leading-none cursor-pointer active:text-amber";

function toMonthKey(month: MonthSelection): string {
  return `${month.year}-${String(month.month).padStart(2, "0")}`;
}

function MonthStepButton({ direction, className, onShiftMonth }: MonthStepButtonProps) {
  const label = direction === -1 ? "Prethodni mjesec" : "Sljedeći mjesec";
  const arrow = direction === -1 ? "‹" : "›";
  return (
    <button type="button" className={className} aria-label={label} title={label} onClick={() => onShiftMonth(direction)}>
      {arrow}
    </button>
  );
}

export default function MonthNav({ monthList, selectedMonth, onPickMonth, onShiftMonth }: MonthNavProps) {
  const selectedMonthIndex = toMonthIndex(selectedMonth);

  /* The list ends where the desktop window ends (the current month unless the user
     stepped past it) and always contains the selected month, however old. */
  const windowEndIndex = monthList.length > 0 ? toMonthIndex(monthList[monthList.length - 1]) : selectedMonthIndex;
  const newestPickerIndex = Math.max(windowEndIndex, selectedMonthIndex);
  const oldestPickerIndex = Math.min(newestPickerIndex - PHONE_PICKER_MONTH_COUNT + 1, selectedMonthIndex);
  const pickerMonths = Array.from(
    { length: newestPickerIndex - oldestPickerIndex + 1 },
    (_, offset) => fromMonthIndex(newestPickerIndex - offset)
  );

  function handlePickFromList(event: ChangeEvent<HTMLSelectElement>) {
    const pickedMonth = pickerMonths.find((month) => toMonthKey(month) === event.target.value);
    if (pickedMonth) onPickMonth(pickedMonth);
  }

  return (
    <div role="group" aria-label="Odabir mjeseca" className="w-full sm:w-auto">
      {/* Phones: one compact row. The invisible native <select> sits over the label,
          so a tap opens the system month list — no custom popup to maintain. */}
      <div className="month-stepper flex items-center sm:hidden">
        <MonthStepButton direction={-1} className={PHONE_STEP_BUTTON_CLASS} onShiftMonth={onShiftMonth} />
        <div className="month-stepper-label relative flex-1 min-w-0 h-11 flex items-center justify-center gap-2">
          <span className="font-body text-base font-semibold text-text-bright truncate">
            {FULL_MONTH_NAMES[selectedMonth.month]} {selectedMonth.year}
          </span>
          <svg aria-hidden="true" className="text-text-dim shrink-0" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M6 9l6 6 6-6" />
          </svg>
          <select
            aria-label="Odaberi mjesec"
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer text-base"
            value={toMonthKey(selectedMonth)}
            onChange={handlePickFromList}
          >
            {pickerMonths.map((month) => (
              <option key={toMonthKey(month)} value={toMonthKey(month)}>
                {FULL_MONTH_NAMES[month.month]} {month.year}
              </option>
            ))}
          </select>
        </div>
        <MonthStepButton direction={1} className={PHONE_STEP_BUTTON_CLASS} onShiftMonth={onShiftMonth} />
      </div>

      {/* From sm up: the row of months, one click per month */}
      <div className="hidden sm:flex gap-1.5 flex-wrap items-center">
        <MonthStepButton direction={-1} className={`${DESKTOP_BUTTON_CLASS} text-base font-bold leading-none`} onShiftMonth={onShiftMonth} />
        {monthList.map((entry) => {
          const isActive = entry.month === selectedMonth.month && entry.year === selectedMonth.year;
          const activeClass = isActive ? " bg-amber! text-background! border-amber! font-semibold!" : "";
          return (
            <button
              key={toMonthKey(entry)}
              type="button"
              className={`${DESKTOP_BUTTON_CLASS} text-xs${activeClass}`}
              aria-pressed={isActive}
              onClick={() => onPickMonth(entry)}
            >
              {MONTH_NAMES[entry.month]} {entry.year}
            </button>
          );
        })}
        <MonthStepButton direction={1} className={`${DESKTOP_BUTTON_CLASS} text-base font-bold leading-none`} onShiftMonth={onShiftMonth} />
      </div>
    </div>
  );
}
