# Study Flow

Study Flow is a learning-material sharing and practice project. It is not a retail bookstore. Use it to browse study notes, past papers, slides, and other learning resources, take quizzes, track progress, and submit study materials for review.

## Contents

- [Start the project](#start-the-project)
- [Navigate the website](#navigate-the-website)
- [Submission and review workflow](#submission-and-review-workflow)
- [Administrator account](#administrator-account)
- [MongoDB and stored data](#mongodb-and-stored-data)
- [API reference](#api-reference)
- [Troubleshooting](#troubleshooting)

## Start the project

### Requirements

- Node.js 18 or newer
- A reachable MongoDB Atlas cluster (or another MongoDB deployment)
- Python 3.11 and the optional Pix2Text dependencies for local scientific OCR

### Configure MongoDB

1. In MongoDB Atlas, create a cluster and a **database user** with read/write access. This database user is separate from your Atlas website login.
2. Add your current IP address under **Network Access**.
3. In Atlas, select **Connect → Drivers → Node.js** and copy the connection string.
4. Put the URI in `server/.env` on the `MONGODB_URI=` line. Use the database user's username and password and the cluster host Atlas provides. Keep the `/study-flow` database name. URL-encode special characters in the username or password.
5. Keep `server/.env` private and out of Git. The workspace's `.env` is ignored. The tracked `server/.env.example` is only a template; the server loads `server/.env`.

The server also needs `SESSION_SECRET` (at least 32 characters), `ADMIN_EMAIL`, and `ADMIN_PASSWORD` (12 to 72 characters) in `server/.env`. Use your own private values; don't paste credentials into this README or commit them.

### Optional local OCR setup

Scientific OCR runs locally through the open-source Pix2Text package; files are not sent to an OCR provider. Create a Python 3.11 environment and install the optional dependencies:

```powershell
cd server
py -3.11 -m venv .venv-ocr\python311
.\.venv-ocr\python311\Scripts\python.exe -m pip install -r requirements-ocr.txt
```

Set `OCR_PYTHON_COMMAND` in `server/.env` to the environment's Python executable, for example `C:\path\to\Study Flow\server\.venv-ocr\python311\Scripts\python.exe`. On its first run, Pix2Text downloads its open-source model files. Local OCR runs on CPU (without GPU acceleration) and accepts PDFs up to 200 pages by default; change `OCR_MAX_PAGES` to adjust the cap.

### Groq study notes and quizzes

Set `API_Key` in `server/.env` to your Groq API key. The server also accepts `GROQ_API_KEY`; `GROQ_MODEL` optionally selects a model and defaults to `openai/gpt-oss-20b`. Keep the actual key private; `server/.env.example` contains only a placeholder. Groq usage may incur charges under your account.

For an approved, uploaded Pakistan Intermediate PDF with selectable text, a signed-in user can generate a shared study pack from the Help Guide without OCR. The server extracts the text locally with PDF.js and sends the extracted text and course metadata to Groq; the PDF itself is not sent. If no selectable text is found, the same action can use the existing OCR results after an administrator has verified every page. PDF links are not supported by these generation paths. Generation is limited to 200 pages and 40,000 characters of source text and does not run automatically during upload. AI output can be inaccurate; students should compare it with the source.

### Run the API and website

Open two PowerShell terminals in the project folder.

**Terminal 1 — API and database connection:**

```powershell
cd server
npm install
npm start
```

Wait for the `Study Flow API running on http://localhost:3001` message.

**Terminal 2 — React website:**

```powershell
cd client
npm install
npm run dev
```

Open <http://localhost:5173>. Keep both terminals running while using the app. Vite forwards `/api` requests from the website to the API on port 3001.

## Navigate the website

The top navigation changes based on whether you are signed in and your role.

Use the **Module** selector to switch between the existing Study Flow library and the separate Pakistan Intermediate Help Guide.

### Library

- The public landing view lists approved study materials.
- Use the subject selector to filter the list; use **Previous** and **Next** to move through pages.
- Materials with an approved PDF link have an **Open PDF** link.
- Pending and rejected submissions do not appear in the public library.

### Practice

1. Choose a subject.
2. Select **Start quiz**.
3. Choose an answer to see whether it is correct and read the explanation.
4. Select **Continue** to move through the questions.
5. At the end, view your score or start another quiz.

### Dashboard

- Shows quiz performance by subject and topic.
- The **Revise next** panel recommends topics with lower accuracy.
- Quiz progress is stored in this browser, not in the MongoDB account.

### Pakistan Intermediate Help Guide

- The separate guide is designed for Pakistani intermediate students in classes XI and XII. Filter approved resources by board, class, study group, and subject.
- Boards and subjects are flexible: contributors can enter board and subject names, so the module is not limited to one province or examination board.
- Registered users can submit notes, past papers, slides, and other resources. Submissions remain private until an administrator approves them; owners can manage them in **My Catalogue**.
- Uploaded PDFs with selectable text can be used to generate shared AI notes and quizzes after approval. For scanned PDFs and page photos, an administrator can run Scientific OCR and verify its results before generating a study pack. In the searchable-PDF path, extracted text is sent to Groq; the original PDF is not.

### Register and log in

- Select **Register**, enter your name, email, password, and password confirmation. Registration creates a normal user account; users cannot select their own role.
- After successful registration or login, the header shows your name and role.
- Select **Log out** to end your session.
- Your account and server-side session are stored in MongoDB; your browser keeps an HTTP-only session cookie.

### My Catalogue (registered users)

Select **My Catalogue** after logging in.

- Use the form to submit a title, subject, material type, and description. Optionally add an HTTPS PDF link or upload a PDF, image, Word, PowerPoint, Excel, or plain-text file from your computer (up to 20 MB).
- Select **Submit for review**. Your new material appears in your catalogue with a **Pending** label.
- Your catalogue shows each submission's status: **Pending**, **Approved**, or **Rejected**.
- If an administrator rejects a submission, its review reason is shown to you. Select **Edit and resubmit**, make your changes, then save; the material returns to **Pending**.
- Editing an approved item also returns it to **Pending** and temporarily removes it from the public library.
- Select **Delete** to permanently remove one of your submissions.

Only the server assigns the submission owner and status. A user cannot edit or delete another person's material by changing a browser request.

### Admin Review (administrator only)

1. Log in using the administrator email and password configured in the server environment.
2. Select **Admin Review** in the top navigation.
3. Review each pending item's title, subject, description, submitter, and optional PDF link.
4. Select **Approve and publish** to make it visible in the public Library.
5. To decline a submission, enter a clear reason and select **Reject with reason**. The submitter will see that reason in My Catalogue and can revise and resubmit.

The review page is hidden from normal users, and the API also checks the administrator role.

Administrators can also add subjects from the Admin Review page. Enter a subject name and, optionally, comma-separated topics. The new subject is saved in MongoDB and appears in the Library filters, material forms, Practice selector, and Dashboard. New subjects can collect and track submitted materials immediately; quiz questions are still maintained in `server/data/questions.json`.

The **Scientific OCR** tab lists approved uploaded PDFs and images. An administrator can start OCR per file, inspect stored page images and extracted text/LaTeX, correct results, and mark pages verified. Every page must be checked before its content can be used as quiz source; formula blocks and low-confidence blocks are highlighted. Finished or failed OCR jobs can be deleted from the job list; deleting a job also removes its saved page results and any study pack generated from it. OCR scores are model confidence signals, not proof that an equation is mathematically correct; handwriting support is best-effort and must be checked against the source.

Verified OCR text and LaTeX are stored with the material's board, class, subject, chapter, and topic metadata. From the Help Guide, a signed-in user can ask Groq to create one shared study pack for a fully verified source version. It includes notes, key points, and a multiple-choice quiz; it does not modify the existing quiz bank. A changed material or newer OCR run makes a previous OCR-backed pack unavailable.

## Submission and review workflow

```text
Registered user submits material
               ↓
Material appears in their My Catalogue as Pending
               ↓
Administrator reviews the submission
          ↙                 ↘
     Approve                 Reject with reason
        ↓                           ↓
Visible in Library        Owner revises and resubmits
                                    ↓
                                 Pending
```

Only **Approved** materials are returned by the public materials API. A revision to an approved item is hidden until it is approved again.

## Administrator account

On server startup, if the configured `ADMIN_EMAIL` does not already exist, Study Flow creates that account with an administrator role and a bcrypt-hashed password. Public registration always creates a normal user. If the configured email already belongs to a normal user, startup stops rather than silently granting that account administrator permissions.

The local administrator email/password are configured in the private `server/.env` file. Do not copy the password into this README. To change it, update the administrator account securely; changing the bootstrap password alone does not reset an account that already exists.

## MongoDB and stored data

- **MongoDB:** user accounts, subjects, submitted materials, approval status/reasons, OCR jobs, page images, extracted text, LaTeX, confidence scores, review state, shared AI study packs, and Express sessions. The original subjects in `server/data/subjects.json` are copied into MongoDB on startup as defaults; administrator-added subjects are stored there too. Original uploaded files remain in `server/uploads/`.
- **Local JSON files:** quiz questions and the original sample materials. On startup, sample materials are copied idempotently into MongoDB as already approved examples; the source JSON files are retained.
- **Browser storage:** quiz progress for the Dashboard.
- **Material fields:** subject, board/class/group, chapter/topic, title, type, description, optional HTTPS PDF URL or uploaded file, submitting user reference, status, rejection reason, and timestamps.
- **Uploaded files:** uploads are limited to PDF, PNG/JPEG/WebP images, plain text, Word, PowerPoint, and Excel files up to 20 MB. Pending files are visible to their submitter and administrators; approved files can be downloaded from the public library. Share only resources you are allowed to distribute.

## API reference

| Method | Endpoint | Access | Purpose |
| --- | --- | --- | --- |
| `POST` | `/api/auth/register` | Public | Create a normal user account |
| `POST` | `/api/auth/login` | Public | Start a session |
| `POST` | `/api/auth/logout` | Session | End a session |
| `GET` | `/api/auth/me` | Session | Get current user's identity and role |
| `GET` | `/api/subjects` | Public | List study subjects |
| `GET` | `/api/materials` | Public | List approved materials |
| `POST` | `/api/materials` | Session | Submit a pending material |
| `GET` | `/api/intermediate/materials` | Public | List and filter approved Pakistan Intermediate materials |
| `POST` | `/api/intermediate/materials` | Session | Submit a Pakistan Intermediate material for review |
| `GET` | `/api/intermediate/study-packs` | Public | List current packs for approved resources |
| `POST` | `/api/intermediate/materials/:id/study-pack` | Session | Generate or retrieve a pack from an approved uploaded searchable PDF or a verified OCR source |
| `POST` | `/api/intermediate/study-packs/:id/questions/:questionIndex/check` | Public | Check one answer using the pack's `sourceType`; answers are omitted from pack responses |
| `GET` | `/api/my/materials` | Session | List the current user's submissions |
| `PATCH` | `/api/materials/:id` | Owner or admin | Edit; resets status to pending |
| `DELETE` | `/api/materials/:id` | Owner or admin | Delete a material |
| `GET` | `/api/admin/materials/pending` | Admin | List pending submissions |
| `PATCH` | `/api/admin/materials/:id/approve` | Admin | Approve a submission |
| `PATCH` | `/api/admin/materials/:id/reject` | Admin | Reject with a reason |
| `GET` | `/api/admin/ocr` | Admin | List eligible materials and OCR jobs |
| `POST` | `/api/admin/materials/:id/ocr` | Admin | Queue local OCR for an approved upload |
| `GET` | `/api/admin/ocr/jobs/:id` | Admin | Read OCR job and page results |
| `PATCH` | `/api/admin/ocr/pages/:id/review` | Admin | Correct and verify an OCR page |
| `GET` | `/api/admin/ocr/jobs/:id/quiz-source` | Admin | Read verified content for quiz authoring |

Private requests without a valid login return `401`; logged-in users without permission receive `403`. Access checks happen on the server, not just in the interface.

## Troubleshooting

- **Atlas authentication failed:** check the database user's username/password in `server/.env`; this is not your Atlas website login. URL-encode special characters in the URI credentials.
- **Atlas server selection or timeout:** confirm the cluster is running and your current IP is allowed in Atlas **Network Access**.
- **Server says to replace URI placeholders:** edit `MONGODB_URI` in `server/.env`, not only `server/.env.example`.
- **Port 3001 already in use:** stop the earlier API terminal with `Ctrl+C`, then start one API instance.
- **Local OCR runtime not found:** install `server/requirements-ocr.txt` in a Python environment and set `OCR_PYTHON_COMMAND` in `server/.env`.
- **First OCR run is slow:** Pix2Text downloads its open-source model files on first use; subsequent OCR runs reuse them.
- **OCR result needs checking:** every page requires an administrator's verification; formula blocks and low-confidence text are intentionally highlighted. Compare them with the stored source page image.
- **Study pack generation is unavailable:** confirm `API_Key` (or `GROQ_API_KEY`) and optionally `GROQ_MODEL` are set in `server/.env`, restart the server, and use an approved uploaded PDF with selectable text. Scanned/image-only PDFs and PDF links are not supported by the current no-OCR path.
- **Admin page is missing:** log out and back in as the configured administrator. Public registration cannot create admin accounts.
- **A submission isn't in the public Library:** check its status in My Catalogue. Only approved materials are public.
