/* Reads the optional native catalogue from one local archive, off the page's
   thread. Only the header, the index and the named tables are read; the page
   terminates this worker to abandon a read. Nothing leaves the device. */
"use strict";

importScripts("arch-core.js", "native-catalogue.js", "native-catalogue-integration.js");

self.onmessage = async event => {
  const data = event.data || {};
  if (data.type !== "load") return;
  try {
    const result = await DialogueNativeCatalogueIntegration.readLocalFile(data.file, DialogueArch, DialogueNativeCatalogue);
    self.postMessage({ type: "done", ...result });
  } catch (error) {
    self.postMessage({ type: "error", name: error && error.name || "Error", message: error && error.message ? error.message : String(error) });
  }
};
