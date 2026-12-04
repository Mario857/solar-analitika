import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  LineElement,
  PointElement,
  Filler,
  Legend,
  Tooltip,
} from "chart.js";

ChartJS.register(
  CategoryScale,
  LinearScale,
  BarElement,
  LineElement,
  PointElement,
  Filler,
  Legend,
  Tooltip
);

/* Matches --color-text-dim in globals.css; canvas text can't read CSS variables.
   #8496aa keeps axis/legend labels above WCAG AA 4.5:1 on all dark surfaces. */
const CHART_LABEL_COLOR = "#8496aa";
/* 12px is the smallest size that stays legible for chart labels on mobile */
const CHART_LABEL_FONT = { family: "'IBM Plex Mono'", size: 12 };

export const CHART_OPTIONS = {
  responsive: true,
  maintainAspectRatio: false,
  plugins: {
    legend: {
      display: true,
      labels: {
        color: CHART_LABEL_COLOR,
        font: CHART_LABEL_FONT,
      },
    },
  },
  scales: {
    x: {
      ticks: { color: CHART_LABEL_COLOR, font: CHART_LABEL_FONT },
      grid: { color: "#1c2a3c40" },
    },
    y: {
      ticks: { color: CHART_LABEL_COLOR, font: CHART_LABEL_FONT },
      grid: { color: "#1c2a3c40" },
    },
  },
};
