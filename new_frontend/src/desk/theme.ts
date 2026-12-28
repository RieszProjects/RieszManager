import { alpha, createTheme } from "@mui/material/styles";
import { font, layout, radius } from "@/theme/tokens";

// One palette drives native CSS (including portals) and MUI.
const ink = {
  bg: "#fcfaf3", bg1: "#f4f2e7", bg2: "#fffef9", bg3: "#e6eee4", bg4: "#dae5d9",
  line: "#cbd4c6", "line-soft": "#dfe4d8",
  text: "#1c362e", text2: "#39554b", text3: "#586d62", text4: "#69786c",
  sage: "#24634e", "sage-strong": "#104937", "sage-deep": "#58826d",
  amber: "#955119", "amber-strong": "#793c11",
  danger: "#ae4038", "danger-strong": "#902e28", rose: "#a44250",
  info: "#386583", "info-strong": "#24526b", slate: "#416484", warn: "#895612",
  "on-amber": "#fffaf0", "on-sage": "#fffef7", "code-bg": "#f6f6ee",
};

const employee = new URLSearchParams(location.search).has("session");
const shadow = `0 12px 42px ${alpha(ink.text, 0.16)}`;
const surface = { background: ink.bg2, border: `1px solid ${ink.line}`, boxShadow: shadow };

export const deskTheme = createTheme({
  palette: {
    mode: "light",
    background: { default: ink.bg, paper: ink.bg2 },
    text: { primary: ink.text, secondary: ink.text2, disabled: ink.text4 },
    divider: ink.line,
    primary: { main: ink.sage, contrastText: ink["on-sage"] },
    secondary: { main: ink.amber, contrastText: ink["on-amber"] },
    error: { main: ink.danger },
    warning: { main: ink.warn },
    info: { main: ink.info },
    success: { main: ink.sage },
    action: { hover: alpha(ink.sage, 0.07), selected: alpha(ink.sage, 0.12) },
  },
  shape: { borderRadius: radius.md },
  typography: {
    fontFamily: font.sans,
    h6: { fontFamily: font.display, fontWeight: 600, fontSize: "1.2rem" },
    button: { textTransform: "none", fontWeight: 500 },
  },
  components: {
    // Keep the project drawer available via RightPanelButton even in a maximized employee window.
    MuiUseMediaQuery: {
      defaultProps: {
        matchMedia: (query) => window.matchMedia(
          query === `(min-width:${layout.wideBreakpoint}px)` && employee
            ? "not all" : query
        ),
      },
    },
    MuiCssBaseline: {
      styleOverrides: {
        "html:root": Object.fromEntries(Object.entries(ink).map(([key, value]) => [`--${key}`, value])),
      },
    },
    MuiDialog: { styleOverrides: { paper: surface } },
    MuiDrawer: { styleOverrides: { paper: { background: ink.bg1 } } },
    MuiMenu: { styleOverrides: { paper: surface, list: { padding: 4 } } },
    MuiMenuItem: { styleOverrides: { root: { borderRadius: radius.sm, fontSize: 13.5, minHeight: 34, gap: 10 } } },
    MuiButton: { defaultProps: { disableElevation: true } },
    MuiIconButton: { styleOverrides: { root: { borderRadius: radius.md, color: ink.text2 } } },
    MuiTooltip: { defaultProps: { enterDelay: 400 }, styleOverrides: { tooltip: { background: ink.text, fontSize: 12 } } },
    MuiTextField: { defaultProps: { variant: "outlined", size: "small" } },
    MuiOutlinedInput: { styleOverrides: { root: { background: ink.bg, "& fieldset": { borderColor: ink.line } } } },
    MuiSnackbarContent: { styleOverrides: { root: { ...surface, color: ink.text } } },
    MuiTab: { styleOverrides: { root: { minHeight: 40, fontSize: 13.5 } } },
    MuiTabs: { styleOverrides: { root: { minHeight: 40 }, indicator: { background: ink.amber } } },
  },
});
