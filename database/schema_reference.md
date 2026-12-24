# MongoDB Database Schema Reference

Database name (from `MONGO_DB_NAME`): `personal_finance_explainer`

No connection strings or credentials are stored in this file.

## Collections

### 1. `documents` (existing)
Stores uploaded document metadata synced alongside local `backend/uploads/`.
- `saved_filename` (string, unique identifier)
- `original_filename` (string)
- `file_type` (string: `PDF`, `DOCX`, `JPG`, `JPEG`, `PNG`)
- `file_size_bytes` (int)
- `processing_status` (string: `uploaded`, `extracted`, `summarized`, `ocr_not_supported`)
- `uploaded_at` (UTC datetime)
- `updated_at` (UTC datetime)

### 2. `summaries` (existing)
Stores generated summary history per document.
- `summary_id` (string UUID hex)
- `saved_filename` (string)
- `model` (string)
- `summary` (object)
- `created_at` (UTC datetime)

### 3. `sessions` (existing)
Stores user session labels and associated document filenames.
- `session_id` (string UUID hex)
- `label` (string)
- `document_filenames` (array of strings)
- `created_at` (UTC datetime)
- `updated_at` (UTC datetime)

### 4. `budget_entries` (new)
Stores extracted, user-entered, or estimated income, expense, and obligation items.
- `entry_id` (string UUID hex)
- `profile_id` (string, default `"default"`)
- `entry_type` (string: `income` | `expense` | `obligation`)
- `category` (string: `Housing`, `Food`, `Transportation`, `Education`, `Healthcare`, `Utilities`, `Shopping`, `Other`, or `Income`)
- `label` (string)
- `amount` (float, >= 0)
- `frequency` (string: `recurring` | `one_time` | `ambiguous`)
- `source` (string: `extracted` | `user_entered` | `estimated`)
- `currency` (string, default `"INR"`)
- `document_filename` (string | null)
- `source_page` (string | null)
- `notes` (string)
- `created_at` (UTC datetime)
- `updated_at` (UTC datetime)

### 5. `budget_plans` (new)
Stores planned monthly category budget targets and optional savings target.
- `profile_id` (string, unique)
- `currency` (string)
- `monthly_income_override` (float | null)
- `savings_target_percent` (float, default `20.0`)
- `category_targets` (object mapping category name → planned monthly float)
- `created_at` (UTC datetime)
- `updated_at` (UTC datetime)

### 6. `chat_messages` (new)
Stores multilingual RAG Q&A turns per document.
- `message_id` (string UUID hex)
- `saved_filename` (string)
- `question` (string)
- `answer` (string)
- `language_code` (string, e.g. `en`, `te`, `hi`, `ta`, `kn`, `ml`)
- `answer_found` (bool)
- `sources` (array of source chunk objects)
- `created_at` (UTC datetime)
