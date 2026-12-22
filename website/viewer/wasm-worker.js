// SPDX-License-Identifier: GPL-3.0-only
// Worker entry for the WASM shader translation service (wasm-service.js).
// The host creates this worker as a module worker and sends the module
// configuration in the init message, so the entry only starts the runtime.
import {startWorkerRuntime} from "./wasm-service.js";
startWorkerRuntime();
