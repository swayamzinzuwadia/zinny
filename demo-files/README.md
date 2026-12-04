# Demo files

The files the demo data refers to (certificates, invoices, lesson videos and PDFs, institute
images), made by `npm run db:seed` together with the demo database that production was loaded
with. A demo deployment (ZINNY_DEMO=1) reads a stored file from here when it can't find it on
its own disk (`demoFilesDir` in src/contracts/storage.ts), because a serverless deployment has
no disk that lasts. Nothing reads this folder outside a demo deployment.

Delete this folder once production stores files in a bucket (STORAGE_DRIVER=s3). Regenerate it
only together with the production demo data: the paths contain the ids of that data.
