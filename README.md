# AI-Powered Personal Finance Document Explainer

> **Understand financial documents in simple language --- with AI,
> multilingual explanations, and voice assistance.**

An AI-powered web application that helps users understand financial
documents such as credit-card bills, loan agreements, and other
financial PDFs. Users can upload documents, generate summaries, ask
questions with page references, extract important financial details,
compare documents, translate explanations, and listen to them in
supported languages.

## Table of Contents

-   [Problem Statement](#problem-statement)
-   [Objectives](#objectives)
-   [Key Features](#key-features)
-   [Technology Stack](#technology-stack)
-   [System Architecture](#system-architecture)
-   [Application Workflow](#application-workflow)
-   [Use Case Diagram](#use-case-diagram)
-   [RAG Question-Answering Flow](#rag-question-answering-flow)
-   [Database Design](#database-design)
-   [Security and Privacy](#security-and-privacy)
-   [Installation and Local Setup](#installation-and-local-setup)
-   [Environment Configuration](#environment-configuration)
-   [API Overview](#api-overview)
-   [Testing](#testing)
-   [Deployment](#deployment)
-   [Project Structure](#project-structure)
-   [Limitations and Future
    Enhancements](#limitations-and-future-enhancements)
-   [Disclaimer](#disclaimer)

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

-   Allow users to upload supported financial documents.
-   Extract text from digital and scanned documents.
-   Generate simple AI-powered summaries and explanations.
-   Answer questions using information retrieved from uploaded
    documents.
-   Display source document names and page references where available.
-   Extract important financial fields such as interest rates, EMIs,
    fees, and due dates.
-   Compare two financial documents.
-   Translate explanations into supported languages and provide voice
    output where available.
-   Support basic budget tracking and a financial-health overview.
-   Protect user accounts and keep user data separated.

## Key Features

  -----------------------------------------------------------------------
  Feature                             Description
  ----------------------------------- -----------------------------------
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
  -----------------------------------------------------------------------

## Technology Stack

  Layer                 Technologies
  --------------------- ------------------------------------------------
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
    U[User] --> FE[React + Vite Frontend]
    FE -->|HTTPS / REST API| API[FastAPI Backend]
    API --> AUTH[Authentication and Authorization]
    API --> UP[Document Upload and Validation]
    UP --> EXT[PDF / DOCX Text Extraction]
    UP --> OCR[Tesseract OCR for Scanned Files]
    EXT --> PROC[Text Cleaning and Chunking]
    OCR --> PROC
    PROC --> EMB[Sentence Transformer Embeddings]
    EMB --> FAISS[(FAISS Vector Index)]
    PROC --> DB[(MongoDB Atlas)]
    API --> LLM[Groq LLM]
    FAISS -->|Relevant document chunks| LLM
    LLM --> OUT[Summary / Chat / Financial Insights]
    API --> TR[Translation Service]
    TR --> TTS[Text-to-Speech]
    OUT --> FE
    TTS --> FE
    API --> PDF[PDF Report Generator]
    PDF --> FE
    API --> BUD[Budget and Financial Health Services]
    BUD --> DB
```

### Architecture explanation

1.  The user interacts with the React frontend.
2.  The frontend sends authenticated API requests to the FastAPI
    backend.
3.  The backend validates the request and processes uploaded documents.
4.  Text is extracted from digital documents; OCR is used for supported
    scanned files and images.
5.  Extracted text is cleaned, split into chunks, converted into
    embeddings, and indexed for semantic retrieval.
6.  MongoDB stores application records, while FAISS supports similarity
    search over indexed document chunks.
7.  Relevant content is passed to the language model to generate
    summaries and document-grounded answers.
8.  Translation and text-to-speech services provide supported language
    and voice features.
9.  The frontend displays results and provides downloadable reports.

## Application Workflow

``` mermaid
flowchart TD
    A([Start]) --> B[Open Web Application]
    B --> C{Registered User?}
    C -->|No| D[Register]
    C -->|Yes| E[Login]
    D --> E
    E --> F[Open Dashboard]
    F --> G[Upload Financial Document]
    G --> H[Validate File]
    H --> I{Valid and Supported?}
    I -->|No| J[Show Validation Error]
    J --> G
    I -->|Yes| K[Extract Text / OCR]
    K --> L[Clean and Split Text]
    L --> M[Create Embeddings and Index]
    M --> N[Save Document Records]
    N --> O{Choose Feature}
    O --> P[Generate Summary]
    O --> Q[Ask Document Questions]
    O --> R[Extract Financial Details]
    O --> S[Compare Documents]
    O --> T[Translate and Listen]
    O --> V[Generate PDF Report]
    O --> W[Use Budget Planner]
    P --> X[Display Results]
    Q --> X
    R --> X
    S --> X
    T --> X
    V --> X
    W --> X
    X --> Y([End])
```

## Use Case Diagram

``` mermaid
flowchart LR
    User([User])
    subgraph System[AI Personal Finance Document Explainer]
      UC1((Register / Login))
      UC2((Upload Document))
      UC3((View Dashboard))
      UC4((Generate Summary))
      UC5((Ask Questions))
      UC6((View Source Pages))
      UC7((Extract Financial Details))
      UC8((Compare Documents))
      UC9((Translate Explanation))
      UC10((Listen to Explanation))
      UC11((Download PDF Report))
      UC12((Manage Budget))
      UC13((View Financial Health))
      UC14((Logout))
    end
    User --- UC1
    User --- UC2
    User --- UC3
    User --- UC4
    User --- UC5
    User --- UC6
    User --- UC7
    User --- UC8
    User --- UC9
    User --- UC10
    User --- UC11
    User --- UC12
    User --- UC13
    User --- UC14
```

## RAG Question-Answering Flow

Retrieval-Augmented Generation (RAG) grounds an answer in relevant
content from the user's uploaded documents.

``` mermaid
flowchart TD
    A[User asks a question] --> B[Convert question into embedding]
    B --> C[Search relevant chunks in FAISS]
    C --> D[Retrieve matching text and page metadata]
    D --> E{Relevant evidence found?}
    E -->|No| F[Return a not-found response]
    E -->|Yes| G[Send question and evidence to Groq LLM]
    G --> H[Generate document-grounded answer]
    H --> I[Attach available filename and page references]
    I --> J[Display answer in chat]
```

## Database Design

The following is a conceptual overview of the main MongoDB collections.
Exact fields may change as the application evolves.

``` mermaid
erDiagram
    USERS ||--o{ DOCUMENTS : uploads
    USERS ||--o{ SUMMARIES : owns
    USERS ||--o{ SESSIONS : creates
    USERS ||--o{ BUDGET_ENTRIES : records
    USERS ||--o{ BUDGET_PLANS : maintains
    USERS ||--o{ CHAT_MESSAGES : sends
    DOCUMENTS ||--o{ SUMMARIES : has
    DOCUMENTS ||--o{ CHAT_MESSAGES : provides_context

    USERS {
      string user_id
      string email
      string password_hash
    }
    DOCUMENTS {
      string document_id
      string user_id
      string original_filename
      string file_type
      datetime uploaded_at
    }
    SUMMARIES {
      string summary_id
      string user_id
      string document_id
      string summary_text
      datetime created_at
    }
    SESSIONS {
      string session_id
      string user_id
      datetime created_at
    }
    BUDGET_ENTRIES {
      string entry_id
      string user_id
      string category
      number amount
      string entry_type
    }
    BUDGET_PLANS {
      string plan_id
      string user_id
      number planned_income
    }
    CHAT_MESSAGES {
      string message_id
      string user_id
      string document_id
      string question
      string answer
    }
```

**Note:** This is a high-level logical diagram, not a claim that MongoDB
uses relational foreign-key constraints. MongoDB stores documents in
collections, and the application associates records using identifiers.

## Security and Privacy

-   Passwords are stored as password hashes using Argon2id rather than
    plain text.
-   Protected endpoints require authenticated access.
-   JWT-based authentication is used for access control.
-   CSRF protection is applied to cookie-authenticated requests.
-   Application records and uploaded-document access are scoped to the
    authenticated user.
-   Do not commit `.env` files, API keys, database credentials, or
    private user documents to GitHub.

## Installation and Local Setup

### Prerequisites

-   Python 3.11
-   Node.js and npm
-   Git
-   MongoDB Atlas account or a MongoDB instance
-   Tesseract OCR installed if local OCR is required
-   Groq API key

### 1. Clone the repository

``` bash
git clone https://github.com/indupalli-hue/AI-Personal-Finance.git
cd AI-Personal-Finance
```

> Replace the clone URL above with the exact URL of your GitHub
> repository if it differs.

### 2. Configure the backend

``` powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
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

### 3. Configure the frontend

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

-   MongoDB connection URI and database name
-   Groq API key
-   JWT secret
-   Allowed frontend origins
-   Upload and vector-index storage directories
-   Tesseract executable path, if it is not detected automatically
-   Cookie security settings for the deployment environment

**Important:** Never put real values in this README. Do not commit
`.env`, access tokens, passwords, API keys, or uploaded financial
documents.

## API Overview

The backend exposes REST endpoints. The main endpoint groups include:

  ---------------------------------------------------------------------------
  Area                                Example endpoints
  ----------------------------------- ---------------------------------------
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
  ---------------------------------------------------------------------------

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

-   Frontend: `https://ai-personal-finance-gray.vercel.app/`
-   Backend health check:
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
├── backend/
│   ├── main.py
│   ├── requirements.txt
│   ├── Dockerfile
│   └── ... backend routers, services, models and tests
├── frontend/
│   ├── src/
│   ├── package.json
│   └── ... React application files
├── database/
├── render.yaml
└── README.md
```

Adjust this tree to match the actual folders and files in your latest
GitHub branch.

## Limitations and Future Enhancements

-   Add durable object storage for uploaded files and persistent storage
    for vector indexes.
-   Add stronger background processing for large documents.
-   Expand language and voice coverage where reliable voices are
    available.
-   Improve extraction accuracy for complex tables and low-quality
    scans.
-   Add configurable reminders and richer financial trend analysis.
-   Add more automated integration and end-to-end tests.
-   Improve deployment scalability and monitoring.

## Disclaimer

This application is an educational information assistant. AI-generated
summaries and extracted values may contain errors or omissions. Users
should verify important amounts, due dates, fees, and contractual terms
against the original document and contact their financial institution or
a qualified professional for decisions. The application does not provide
guaranteed financial, legal, or investment advice.

## Author

**Project:** AI-Powered Personal Finance Document Explainer\
**Developed as:** BTech project

Add your name, department, college, academic year, and team details here
if required by your institution.
