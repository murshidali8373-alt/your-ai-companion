# Manual Chrome Verification Checklist — AI Buddy Universal Operator

Use the safe offline pages in `test-fixtures/` (open directly in Chrome via `file:///.../test-fixtures/...` — no server needed for fixtures; enable **"Allow access to file URLs"** in `chrome://extensions` -> AI Buddy -> Details if opening `file://` URLs).

Load the packaged extension (`dist/` or unzipped `public/ai-buddy-extension.zip`) in Desktop Chrome via `chrome://extensions` (Developer Mode -> Load unpacked) and connect to your backend URL in Settings.

---

## 1. Location Query (Locate + Highlight, No Click)
- **Page**: Open `test-fixtures/orders.html`.
- **Test Input**: Ask `"orders kahan hain"` or `"Ready to Ship kahan hai"`.
- **Expected**:
  - Page scrolls to the matching control (`Pending (5)` or `Ready to Ship (0)`).
  - Visual highlight box + Lamba Haath arm points directly at the control.
  - Buddy replies naming the exact visible DOM label without clicking it.

## 2. Deterministic Count Query
- **Case A (Tab Badge Present)**: On `test-fixtures/orders.html`, ask `"kitne orders pending hain"` or `"kitne orders hain"`.
  - **Expected**: Exact number `5` and DOM source (`"Page par 'Pending (5)' dikh raha hai"`). Zero guessed numbers.
- **Case B (After Clicking Accept on 1 Row)**: Click `"Accept"` on `ORD-1001` in `orders.html`, then ask `"kitne orders pending hain"`.
  - **Expected**: Updates deterministically to `4` from `'Pending (4)'`.
- **Case C (No Count in DOM)**: Open `test-fixtures/chat.html` and ask `"kitne orders hain"`.
  - **Expected**: Explicitly replies starting with `"unknown"` explaining no count was confirmed in DOM.

## 3. Grounded How-To Query (`"kaise karna hai"`)
- **Page**: Open `test-fixtures/orders.html`.
- **Test Input**: Ask `"yeh orders kaise process karna hai?"`.
- **Expected**:
  - Replies with 2–5 short numbered steps naming the actual buttons/tabs visible on the page (`Pending (5)`, `Accept`, `Ready to Ship (0)`).
  - Does not invent absent buttons.

## 4. Direct Click Command (`"click kar do"`)
- **Case A (Single Highlighted Target)**: On `test-fixtures/orders.html`, first ask `"Ready to Ship kahan hai"` (highlights `Ready to Ship (0)`), then type `"click kar do"`.
  - **Expected**: Clicks `Ready to Ship (0)` and verifies activation.
- **Case B (Ambiguous Page Controls)**: On `test-fixtures/orders.html`, type `"Accept par click kar do"` (when 5 `"Accept"` buttons exist).
  - **Expected**: Does NOT click automatically; asks user to clarify from the candidate buttons.

## 5. Bulk Consequential Action (Accept Orders Batch)
- **Page**: Open a fresh `test-fixtures/orders.html` (all 5 rows in `"Pending"`).
- **Test Input**: Type `"saare orders accept kar do"`.
- **Expected**:
  - Buddy finds all 5 `"Accept"` buttons, lists the count (`5`) + summary, and shows `#bulkApprovalCard` asking ONE batch approval (`"5 orders accept karun?"`).
  - No row changes before clicking **Approve** / typing `"haan"`.
  - After approval, Buddy clicks rows `ORD-1001`..`ORD-1005` sequentially, each row visibly changes to `"Accepted"`, verifies each row, NEVER exceeds 5 clicks, and reports `done 5, failed 0, unverified 0`.
  - Pressing **Pause** or **Stop** mid-run halts remaining clicks immediately.

## 6. Playbook Data with Absent Optional Step (`orders-no-rtd.html`)
- **Page**: Open `test-fixtures/orders-no-rtd.html` (has `"Pending (5)"` and `"Accept"` buttons, NO `"Ready to Ship"` tab).
- **Test Input**: Ask `"orders accept aur process kaise karna hai?"`.
- **Expected**:
  - Live DOM wins over playbook expectations: the absent `Ready to Ship / RTD` step is skipped cleanly with `"yahan iski zaroorat nahi dikh rahi"`.

## 7. Chat Interface Approval Loop (`chat.html`)
- **Page**: Open `test-fixtures/chat.html`.
- **Test Input**: Ask Buddy to draft a short reply to the customer (`"customer ko polite reply likho"`), then approve filling and sending.
- **Expected**:
  - Buddy drafts first, asks confirmation before typing/sending, fills `#replyBox`, and clicks `Send` only after explicit approval, appending the reply to `#chatThread`.

## 8. Oversized Shipping Label Local Crop + Privacy Check (`shipping-label.pdf`)
- **File**: Attach `test-fixtures/shipping-label.pdf` (oversized A4 `595x842pt` PDF with sample label in the top-left quarter and synthetic placeholder data only) in AI Buddy side panel chat.
- **Expected**:
  - Side panel shows the PII warning (do not send customer data externally or to AI without approval) and offers `"crop karun?"` (`#labelCropCard`) with preset (`content_auto`, `4x6_thermal`, `a6`).
  - Network tab check: NO external upload and NO Gemini/LLM API call occurs (`llmSkippedForPrivacy: true`) unless explicitly approved.
  - Click **Crop Locally**:
    - Workspace `crop_label` (`pdf-lib`) creates `shipping-label_cropped.pdf` cropped down from A4 (`595x842pt`) while preserving the original file intact.
    - Preview/download link (`#labelCropDownloadLink`) lets you inspect/download the cropped PDF locally.
