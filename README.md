# AI-Powered Personal Finance Document Explainer

> \\\*\\\*Understand financial documents in simple language --- with AI,
> multilingual explanations, and voice assistance.\\\*\\\*

An AI-powered web application that helps users understand financial
documents such as credit-card bills, loan agreements, and other
financial PDFs. Users can upload documents, generate summaries, ask
questions with page references, extract important financial details,
compare documents, translate explanations, and listen to them in
supported languages.

## Table of Contents

* [Problem Statement](#problem-statement)
* [Objectives](#objectives)
* [Key Features](#key-features)
* [Technology Stack](#technology-stack)
* [System Architecture](#system-architecture)
* !\[System Architecture](docs/diagrams/system-architecture.png)
* [Application Workflow](#application-workflow)
* [Use Case Diagram](#use-case-diagram)
* [RAG Question-Answering Flow](#rag-question-answering-flow)
* [Database Design](#database-design)
* [Security and Privacy](#security-and-privacy)
* [Installation and Local Setup](#installation-and-local-setup)
* [Environment Configuration](#environment-configuration)
* [API Overview](#api-overview)
* [Testing](#testing)
* [Deployment](#deployment)
* [Project Structure](#project-structure)
* [Limitations and Future
Enhancements](#limitations-and-future-enhancements)
* [Disclaimer](#disclaimer)

## Problem Statement

Financial documents often contain complex terminology, fees, interest
rates, repayment conditions, and due dates. Many users may find these
documents difficult to understand, especially when the information is
available only in a language they are not comfortable with. Manually
reading and comparing multiple documents can also take time.

This project provides an accessible interface that uses document
processing and AI to explain financial information in simpler language
and provide supporting page references.

## Objectives

* Allow users to upload supported financial documents.
* Extract text from digital and scanned documents.
* Generate simple AI-powered summaries and explanations.
* Answer questions using information retrieved from uploaded
documents.
* Display source document names and page references where available.
* Extract important financial fields such as interest rates, EMIs,
fees, and due dates.
* Compare two financial documents.
* Translate explanations into supported languages and provide voice
output where available.
* Support basic budget tracking and a financial-health overview.
* Protect user accounts and keep user data separated.

## Key Features

\---

Feature                             Description

\---

User authentication                 Registration, login, logout, and
protected application features

Document upload                     Upload supported PDF, DOCX, and
image documents

Text extraction and OCR             Extract text from digital files and
use OCR for supported scanned
files/images

AI summary                          Convert document content into a
simpler summary

AI document chat                    Ask questions about uploaded
documents

Source references                   Display relevant document and page
references when available

Financial information extraction    Identify fields such as interest
rate, due date, EMI, fees, and
outstanding amount when present

Document comparison                 Compare selected financial details
across two documents

Multilingual explanations           Translate explanations into
supported languages

Voice explanation                   Listen to supported language
explanations using text-to-speech

PDF report                          Generate a downloadable report

Budget planner                      Record and review income and
expenses

Financial health overview           Display a score and its available
metric breakdown

Dashboard                           View document and financial
overview information
---

## Technology Stack

Layer                 Technologies

\---

Frontend              React.js, Vite, Tailwind CSS
Backend               Python 3.11, FastAPI
Database              MongoDB Atlas, PyMongo
Document processing   PDF/DOCX text extraction, Tesseract OCR
Embeddings            Sentence Transformers (`all-MiniLM-L6-v2`)
Vector search         FAISS
Generative AI         Groq Cloud LLM API
Text-to-speech        Edge TTS; gTTS for supported fallback language
PDF reports           ReportLab
Authentication        JWT, Argon2 password hashing, CSRF protection
Version control       Git and GitHub
Deployment            Vercel (frontend), Render (backend)

## System Architecture

The following architecture diagram is written in Mermaid. GitHub renders
it directly when viewing this README.

``` mermaid
flowchart TB
    U\\\[User] --> FE\\\[React + Vite Frontend]
    FE -->|HTTPS / REST API| API\\\[FastAPI Backend]
    API --> AUTH\\\[Authentication and Authorization]
    API --> UP\\\[Document Upload and Validation]
    UP --> EXT\\\[PDF / DOCX Text Extraction]
    UP --> OCR\\\[Tesseract OCR for Scanned Files]
    EXT --> PROC\\\[Text Cleaning and Chunking]
    OCR --> PROC
    PROC --> EMB\\\[Sentence Transformer Embeddings]
    EMB --> FAISS\\\[(FAISS Vector Index)]
    PROC --> DB\\\[(MongoDB Atlas)]
    API --> LLM\\\[Groq LLM]
    FAISS -->|Relevant document chunks| LLM
    LLM --> OUT\\\[Summary / Chat / Financial Insights]
    API --> TR\\\[Translation Service]
    TR --> TTS\\\[Text-to-Speech]
    OUT --> FE
    TTS --> FE
    API --> PDF\\\[PDF Report Generator]
    PDF --> FE
    API --> BUD\\\[Budget and Financial Health Services]
    BUD --> DB
```

### Architecture explanation

1. The user interacts with the React frontend.
2. The frontend sends authenticated API requests to the FastAPI
backend.
3. The backend validates the request and processes uploaded documents.
4. Text is extracted from digital documents; OCR is used for supported
scanned files and images.
5. Extracted text is cleaned, split into chunks, converted into
embeddings, and indexed for semantic retrieval.
6. MongoDB stores application records, while FAISS supports similarity
search over indexed document chunks.
7. Relevant content is passed to the language model to generate
summaries and document-grounded answers.
8. Translation and text-to-speech services provide supported language
and voice features.
9. The frontend displays results and provides downloadable reports.

## Application Workflow

``` mermaid


flowchart TD

&#x20;   A(\[Start]) --> B\[Open Web Application]

&#x20;   B --> C{Registered User?}

&#x20;   C -->|No| D\[Register]

&#x20;   C -->|Yes| E\[Login]

&#x20;   D --> E

&#x20;   E --> F\[Open Dashboard]

&#x20;   F --> G\[Upload Financial Document]

&#x20;   G --> H\[Validate File]

&#x20;   H --> I{Valid and Supported?}

&#x20;   I -->|No| J\[Show Validation Error]

&#x20;   J --> G

&#x20;   I -->|Yes| K\[Extract Text / OCR]

&#x20;   K --> L\[Clean and Split Text]

&#x20;   L --> M\[Create Embeddings and Index]

&#x20;   M --> N\[Save Document Records]

&#x20;   N --> O{Choose Feature}

&#x20;   O --> P\[Generate Summary]

&#x20;   O --> Q\[Ask Document Questions]

&#x20;   O --> R\[Extract Financial Details]

&#x20;   O --> S\[Compare Documents]

&#x20;   O --> T\[Translate and Listen]

&#x20;   O --> V\[Generate PDF Report]

&#x20;   O --> W\[Use Budget Planner]

&#x20;   P --> X\[Display Results]

&#x20;   Q --> X

&#x20;   R --> X

&#x20;   S --> X

&#x20;   T --> X

&#x20;   V --> X

&#x20;   W --> X

&#x20;   X --> Y(\[End])

```

## Use Case Diagram

!\[Use Case Diagram](docs/diagrams/use-case-diagram.png)

## RAG Question-Answering Flow

Retrieval-Augmented Generation (RAG) grounds an answer in relevant
content from the user's uploaded documents.

``` mermaid
flowchart TD
    A\\\[User asks a question] --> B\\\[Convert question into embedding]
    B --> C\\\[Search relevant chunks in FAISS]
    C --> D\\\[Retrieve matching text and page metadata]
    D --> E{Relevant evidence found?}
    E -->|No| F\\\[Return a not-found response]
    E -->|Yes| G\\\[Send question and evidence to Groq LLM]
    G --> H\\\[Generate document-grounded answer]
    H --> I\\\[Attach available filename and page references]
    I --> J\\\[Display answer in chat]
```

## Database Design

The following is a conceptual overview of the main MongoDB collections.
Exact fields may change as the application evolves.

``` mermaid


erDiagram

&#x20;   USERS ||--o{ DOCUMENTS : uploads

&#x20;   USERS ||--o{ SUMMARIES : owns

&#x20;   USERS ||--o{ SESSIONS : creates

&#x20;   USERS ||--o{ BUDGET\_ENTRIES : records

&#x20;   USERS ||--o{ BUDGET\_PLANS : maintains

&#x20;   USERS ||--o{ CHAT\_MESSAGES : sends

&#x20;   DOCUMENTS ||--o{ SUMMARIES : has

&#x20;   DOCUMENTS ||--o{ CHAT\_MESSAGES : provides\_context



&#x20;   USERS {

&#x20;       string user\_id

&#x20;       string email

&#x20;       string password\_hash

&#x20;   }

&#x20;   DOCUMENTS {

&#x20;       string document\_id

&#x20;       string user\_id

&#x20;       string original\_filename

&#x20;       string file\_type

&#x20;       datetime uploaded\_at

&#x20;   }

&#x20;   SUMMARIES {

&#x20;       string summary\_id

&#x20;       string user\_id

&#x20;       string document\_id

&#x20;       string summary\_text

&#x20;       datetime created\_at

&#x20;   }

&#x20;   SESSIONS {

&#x20;       string session\_id

&#x20;       string user\_id

&#x20;       datetime created\_at

&#x20;   }

&#x20;   BUDGET\_ENTRIES {

&#x20;       string entry\_id

&#x20;       string user\_id

&#x20;       string category

&#x20;       number amount

&#x20;       string entry\_type

&#x20;   }

&#x20;   BUDGET\_PLANS {

&#x20;       string plan\_id

&#x20;       string user\_id

&#x20;       number planned\_income

&#x20;   }

&#x20;   CHAT\_MESSAGES {

&#x20;       string message\_id

&#x20;       string user\_id

&#x20;       string document\_id

&#x20;       string question

&#x20;       string answer

&#x20;   }

```

**Note:** This is a high-level logical diagram, not a claim that MongoDB
uses relational foreign-key constraints. MongoDB stores documents in
collections, and the application associates records using identifiers.

## Security and Privacy

* Passwords are stored as password hashes using Argon2id rather than
plain text.
* Protected endpoints require authenticated access.
* JWT-based authentication is used for access control.
* CSRF protection is applied to cookie-authenticated requests.
* Application records and uploaded-document access are scoped to the
authenticated user.
* Do not commit `.env` files, API keys, database credentials, or
private user documents to GitHub.

## Installation and Local Setup

### Prerequisites

* Python 3.11
* Node.js and npm
* Git
* MongoDB Atlas account or a MongoDB instance
* Tesseract OCR installed if local OCR is required
* Groq API key

### 1\. Clone the repository

``` bash
git clone https://github.com/indupalli-hue/AI-Personal-Finance.git
cd AI-Personal-Finance
```

> Replace the clone URL above with the exact URL of your GitHub
> repository if it differs.

### 2\. Configure the backend

``` powershell
cd backend
python -m venv .venv
.\\\\.venv\\\\Scripts\\\\Activate.ps1
pip install -r requirements.txt
```

Create a local `.env` file using `.env.example` as a reference. Add your
own configuration values locally. Never paste secrets into this README
or commit the `.env` file.

Start the backend:

``` powershell
uvicorn main:app --reload
```

Backend local address: `http://127.0.0.1:8000`

API documentation: `http://127.0.0.1:8000/docs`

### 3\. Configure the frontend

Open a second terminal:

``` powershell
cd frontend
npm install
npm run dev
```

Open the local Vite URL shown in the terminal, commonly
`http://localhost:5173`.

## Environment Configuration

Create `backend/.env` locally based on `backend/.env.example` (or the
example file supplied by the project). Typical configuration categories
include:

* MongoDB connection URI and database name
* Groq API key
* JWT secret
* Allowed frontend origins
* Upload and vector-index storage directories
* Tesseract executable path, if it is not detected automatically
* Cookie security settings for the deployment environment

**Important:** Never put real values in this README. Do not commit
`.env`, access tokens, passwords, API keys, or uploaded financial
documents.

## API Overview

The backend exposes REST endpoints. The main endpoint groups include:

\---

Area                                Example endpoints

\---

Health                              `GET /health`

Authentication                      `POST /auth/register`,
`POST /auth/login`, `GET /auth/me`,
`POST /auth/logout`

Documents                           `POST /upload`,
`POST /upload/multiple`,
`GET /documents`,
`DELETE /documents/{filename}`

Summaries                           `POST /summarize/{filename}`,
`GET /documents/{filename}/summaries`

Document chat                       `POST /ask/{filename}`,
`GET /chat/history/{filename}`

Financial details                   `POST /financial-info/{filename}`

Comparison                          `POST /compare`

PDF report                          `GET /report/{filename}`

Languages                           `GET /languages`,
`POST /translate/{filename}`,
`POST /explain-term`

Voice                               `POST /tts/prepare/{filename}`

Budget                              `/budget/entries`, `/budget/plan`,
`/budget/overview`

Dashboard and score                 `GET /dashboard/overview`,
`/financial-health-score`
---

For exact request and response schemas, run the backend and open
`/docs`.

## Testing

The project includes backend tests for core functionality such as
authentication, user data isolation, document processing, and AI-related
services.

Run the available backend test suite from the backend directory:

``` powershell
pytest -q
```

Run the frontend production build from the frontend directory:

``` powershell
npm run build
```

Record the actual latest test/build results before submitting the
project. Do not claim a test passed unless it was run successfully.

## Deployment

The deployed application uses: - **Frontend:** Vercel - **Backend:**
Render - **Database:** MongoDB Atlas

Use the live application links supplied by the project owner:

* Frontend: `https://ai-personal-finance-gray.vercel.app/`
* Backend health check:
`https://ai-personal-finance-backend-va71.onrender.com/health`

Deployment notes: - Configure production environment variables in the
hosting dashboards. - Set the exact frontend origin in the backend CORS
configuration. - Use HTTPS and secure cookie settings in production. -
Check the backend health endpoint after deployment. - Confirm persistent
file and vector-index storage before relying on uploaded documents
across backend restarts. Temporary instance storage may be cleared when
a service restarts or redeploys.

## Project Structure

``` text
AI-Personal-Finance/
â”œâ”€â”€ backend/
â”‚   â”œâ”€â”€ main.py
â”‚   â”œâ”€â”€ requirements.txt
â”‚   â”œâ”€â”€ Dockerfile
â”‚   â””â”€â”€ ... backend routers, services, models and tests
â”œâ”€â”€ frontend/
â”‚   â”œâ”€â”€ src/
â”‚   â”œâ”€â”€ package.json
â”‚   â””â”€â”€ ... React application files
â”œâ”€â”€ database/
â”œâ”€â”€ render.yaml
â””â”€â”€ README.md
```

Adjust this tree to match the actual folders and files in your latest
GitHub branch.

## Limitations and Future Enhancements

* Add durable object storage for uploaded files and persistent storage
for vector indexes.
* Add stronger background processing for large documents.
* Expand language and voice coverage where reliable voices are
available.
* Improve extraction accuracy for complex tables and low-quality
scans.
* Add configurable reminders and richer financial trend analysis.
* Add more automated integration and end-to-end tests.
* Improve deployment scalability and monitoring.

## Disclaimer

This application is an educational information assistant. AI-generated
summaries and extracted values may contain errors or omissions. Users
should verify important amounts, due dates, fees, and contractual terms
against the original document and contact their financial institution or
a qualified professional for decisions. The application does not provide
guaranteed financial, legal, or investment advice.

## Author

**Project:** AI-Powered Personal Finance Document Explainer  
**Developed as:** BTech project

Add your name, department, college, academic year, and team details here
if required by your institution.





\---

## Project Diagrams

### 1\. System Architecture

!\[System Architecture](docs/diagrams/system-architecture.png)

### 2\. Use Case Diagram

!\[Use Case Diagram](docs/diagrams/use-case-diagram.png)

### 3\. DFD Level 0 – Context Diagram

!\[DFD Level 0](docs/diagrams/data-flow-level-0.jpeg)

### 4\. DFD Level 1 – Detailed Data Flow

!\[DFD Level 1](docs/diagrams/data-flow-level-1.png)

### 5\. Entity Relationship Diagram

!\[ER Diagram](docs/diagrams/er-diagram.png)

\## Load Testing



Load testing was performed using \*\*Grafana k6\*\* to evaluate the basic response performance of the deployed frontend and backend.



\### Test Configuration

\- Tool: Grafana k6

\- Virtual Users: 5

\- Test Duration: 30 seconds

\- Frontend: Vercel homepage

\- Backend: Render health endpoint (`/health`)



\### Test Results



| Metric | Frontend | Backend |

|---|---:|---:|

| HTTP Requests | 75 | 70 |

| Average Response Time | 76.12 ms | 161.43 ms |

| Failed Requests | 0% | 0% |

| Checks Passed | 100% | 100% |



\### Conclusion



Both tested endpoints returned successful responses during the initial test with five virtual users over 30 seconds.



\*\*Testing Scope:\*\* These tests covered only the frontend homepage and backend health endpoint. Authenticated workflows, document uploads, database operations, and AI processing were not included.

