import { setupWorker } from 'msw/browser';
import { handlers } from './handlers';
import { initScenario } from './scenario';

export async function startMocks() {
  initScenario();
  const worker = setupWorker(...handlers);
  await worker.start({
    quiet: true,
    // Assets and the dev server pass through. An /api call with no handler falls through to the dev
    // server, gets HTML back, fails its Zod schema and logs a console error, which the QA gate reports.
    onUnhandledFrame: 'bypass',
  });
}
