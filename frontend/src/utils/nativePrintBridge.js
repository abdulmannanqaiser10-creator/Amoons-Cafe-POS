/**
 * Normalizes Android WebView bridge into async window.AmoonsNativePrint.
 * Loaded early from main.jsx when running inside the APK.
 */

export function installNativePrintBridge() {
  if (typeof window === "undefined") return;

  // Already installed by native evaluateJavascript or a previous call.
  if (window.AmoonsNativePrint?.print && window.AmoonsNativePrint?.discover) return;

  if (window.AmoonsNativePrintRaw) {
    window.AmoonsNativePrint = {
      async discover() {
        try {
          return JSON.parse(window.AmoonsNativePrintRaw.discover());
        } catch (error) {
          return { ok: false, message: error?.message || String(error) };
        }
      },
      async probe({ host, port } = {}) {
        try {
          return JSON.parse(
            window.AmoonsNativePrintRaw.probe(String(host || ""), Number(port) || 9100)
          );
        } catch (error) {
          return { ok: false, message: error?.message || String(error) };
        }
      },
      async print({ host, port, data, transport } = {}) {
        try {
          if (typeof window.AmoonsNativePrintRaw.printAuto === "function") {
            return JSON.parse(
              window.AmoonsNativePrintRaw.printAuto(
                String(data || ""),
                String(host || ""),
                Number(port) || 9100,
                String(transport || "auto")
              )
            );
          }
          return JSON.parse(
            window.AmoonsNativePrintRaw.print(
              String(host || ""),
              Number(port) || 9100,
              String(data || "")
            )
          );
        } catch (error) {
          return { ok: false, message: error?.message || String(error) };
        }
      },
      async printAuto(opts = {}) {
        return window.AmoonsNativePrint.print(opts);
      },
    };
  }
}

export function isAndroidNativePrintReady() {
  return Boolean(
    typeof window !== "undefined" &&
      (window.AmoonsNativePrint?.print || window.AmoonsNativePrintRaw?.print)
  );
}
