# connect: environment variables

The website connection itself reads nothing from the environment. Links it returns are built from `APP_URL`, which core already uses.

| Name | Needed | What it is |
|---|---|---|
| `SAMPLE_WEBSITE_API_KEY` | No | The website key the sample institute website (`/sample-website`) uses to call the API, exactly as an outside website would. Make it in Zinny under Settings, Website connection, for the institute the sample site should stand in for. A **live** key (`zk_live_…`) saves the students and orders it sends and opens "Go to my classes"; a **test** key (`zk_test_…`) only shows what would happen. Server only: it is never sent to the browser. When it is unset, `/sample-website` says the sample site isn't connected yet. The API is called on `APP_URL` when that is set, otherwise on the deployment's own Vercel address (`VERCEL_PROJECT_PRODUCTION_URL`). With neither set, the address the page was opened at is used only on this machine (`localhost`); anywhere else the sample site says it isn't connected, so the key is never sent to an address a request made up. |
