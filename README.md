# Student Loan Debt Avalanche Optimizer

> **Legislative Notice (Up to Date as of 11/30/2026):**
> This application is up to date with federal student loan legislation as of **11/30/2026**, including the temporary **Auto-Debit (Autopay) interest rate reduction**:
> - On **July 1, 2026**, the interest rate reduction for borrowers enrolled in auto-debit increased from **0.25% to 1.00%**.
> - This **1.00%** reduction is a **temporary benefit available through June 30, 2028** (reverting to the standard **0.25%** reduction starting **July 1, 2028**).
> - Borrowers must enroll in auto-debit by **11:59 p.m. ET on December 31, 2026** to receive the temporary relief.
> - You can toggle **Enrolled in Auto-Debit (Autopay) Relief** in the *Monthly Budget & Timeline* section to automatically factor this temporary `1.00%` (Jul 2026 – Jun 2028) and `0.25%` (Jul 2028+) APR reduction into all repayment calculations.

---

## Purpose of This App

The **Student Loan Debt Avalanche Optimizer** is a local desktop GUI application (Python backend + React/TypeScript visual dashboard running natively via `pywebview` without opening a browser) designed to help you find the **mathematically optimal way to allocate a monthly payment budget across multiple student loans**.

Using the **Debt Avalanche method**, the app:
1. Pays the **required minimum monthly payment** on every loan currently in active repayment (`$0` minimum required while a loan is still in school, grace, or deferment).
2. Puts **100% of your leftover monthly budget** toward the single loan with the **highest effective interest rate** (with tie-breakers prioritizing highest stated APR, then smallest balance, then unsubsidized loans).
3. Properly distinguishes **Subsidized** vs. **Unsubsidized** loans during in-school, grace, and deferment periods—recognizing that subsidized loans accrue **0% interest** while deferred, so paying accruing unsubsidized loans first saves the most money.
4. Supports **Daily Simple Interest** (accounting for exact calendar days per month and shrinking daily interest charges as principal is paid down) and **auto-calculation of unpaid accrued interest to today**.
5. Compares your Debt Avalanche plan side-by-side against a **Minimum-Only baseline** so you can see exact interest saved, months saved, and your debt-free date.

---

## How to Use It

### 1. Launch the Desktop App
Double-click **`StudentLoanAvalanche.exe`** in the project folder to launch the standalone desktop application directly (no console window or browser required).

*(For development or rebuilding from source: run `.\.venv\Scripts\python.exe main.py`, or rebuild the `.exe` after frontend edits with `npm.cmd run build` inside `frontend/` followed by PyInstaller.)*

### 2. Configure Your Monthly Budget & Timeline (Left Top Card)
- Set the **total monthly amount** you plan to pay toward all student loans combined.
- Enter your **Plan Start Month** and **Graduation Month** (or check **Already graduated** if you are past school/grace).
- Choose whether to use **Daily Simple Interest** or **Standard Monthly (`APR / 12`)**, whether unpaid interest **capitalizes** when entering repayment, and whether **Auto-Debit (Autopay) Relief** is enabled.
- Toggle **Dark Mode** anytime using the Moon/Sun icon button in the top-right corner of the header bar.

### 3. Add Loans, Auto-Cache & Direct File Saving (Left Bottom Card & Top Toolbar)
- **Automatic Session Cache:** Your last edited or imported loan profile, linked file path, and Light/Dark theme preference are automatically cached locally in `~/.student_loan_avalanche/session.json` so reopening the app restores your exact state.
- Click **Add Loan** to enter each loan manually (or click **Sample** in the top bar to load a realistic 5-loan graduation example).
- Click **Import** to load a `.json` or `.txt` loan profile from disk. Once imported (or saved for the first time), the file stays **linked** (`Linked: filename` pill in the top bar).
- Click **Save** (or **Save JSON** / **Save TXT** when matching the linked file's format) to **overwrite that exact linked file directly** without having to browse or re-type the filename. Choosing the other format (`Save JSON` vs. `Save TXT`) lets you save to that format directly.
- Click **Export Report** to export a full human-readable `.txt` report with KPIs, yearly summaries, and month-by-month per-loan allocations.

### 4. Inspect Your Repayment Plan (Main Dashboard)
- **KPI Cards:** View your Debt-Free Date, Total Interest Saved vs. Minimum-Only, Current Avalanche Target loan, Daily Interest trajectory (`today → 12 months`), Required Minimums (Now / Peak), and Subsidized Interest Covered.
- **Graphs & Payoff Roadmap Tab:**
  - *Remaining Balance Trajectory:* Compare Debt Avalanche vs. Minimum-Only using zoom presets (`Avalanche Payoff`, `2 Years`, `5 Years`, `Full Min-Only`) or the draggable range slider under the chart.
  - *12-Month Payment Allocation:* Stacked bar chart of exact dollars routed to each loan over the next 12 months.
  - *Principal vs. Interest Breakdown:* Monthly split between principal reduction and interest charges.
  - *Total Daily Interest Accrual Over Time:* Shows daily interest charges dropping as principal shrinks.
- **Visual Yearly Plan Tab:** Pick any calendar year to see month-by-month visual cards with status badges, stacked allocation bars, exact dollar splits, and loans paid off that year.
- **Full Amortization Table Tab:** Automatically drops off months that have already passed as calendar time moves forward (e.g., Dec 2026 drops off once January 2027 begins, with an optional **Show past** toggle if historical months exist). Expand any month (or click **Expand All Months**) to inspect every loan's starting balance, daily rate, interest accrued, minimum due, extra avalanche payment, and ending balance.

---

## Complete Field Definitions

### Monthly Budget & Timeline Section
| Field | Definition |
| :--- | :--- |
| **Monthly Payment Budget ($/mo)** | The total combined dollar amount you commit to paying across **all** loans each month. First covers all required minimums on loans in active repayment; any remainder goes to the optimal Avalanche target loan. |
| **Plan Start Month** | The starting month (`YYYY-MM`) for the simulation (defaults to the current month). |
| **Graduation Month** | Expected or past graduation month (`YYYY-MM`). Used by loans set to **Auto (Grad Date)** to determine when `In School` ends and `Grace Period` begins. |
| **Already graduated** | Check this if you have already finished school and any grace period—treats loans with `Auto` status as immediately in `Repayment` (unless extra deferment months are set). |
| **Grace Period (mos)** | Number of months after graduation before repayment minimums begin (standard federal grace period is **6 months**). |
| **Extra Deferment (mos)** | Optional additional deferment months after the grace period ends (applies globally across `Auto` loans). |
| **Interest Accrual Method** | **Daily Simple Interest:** Calculates monthly interest using `Principal × Daily Rate × Exact Days in Month` (28–31 days), scaling down daily charges as principal decreases.<br>**Standard Monthly:** Uses simplified `Principal × (APR / 100 / 12)`. |
| **Capitalize unpaid interest when entering repayment** | If checked, unpaid accrued interest is added to principal when a loan transitions from `In School`/`Grace`/`Deferment` into `Repayment`. (Unchecked by default to reflect current federal rules where exiting grace does not capitalize.) |
| **Enrolled in Auto-Debit (Autopay) Relief** | Applies the federal auto-debit APR reduction to loans in **active repayment**: **1.00% APR reduction** from **July 1, 2026 through June 30, 2028** (enroll by Dec 31, 2026, 11:59 p.m. ET), and **0.25% APR reduction** starting **July 1, 2028** onward (floored at 0.00% APR). |

### Individual Loan Fields
| Field | Definition |
| :--- | :--- |
| **Loan Name** | A label to identify the loan (e.g., `Direct Unsubsidized (Year 2)` or `Servicer Group B`). |
| **Loan Type** | **Subsidized:** The government covers interest while the loan is in `In School`, `Grace Period`, or `Deferment` (0% effective interest during those periods).<br>**Unsubsidized:** Accrues interest continuously from disbursement, including during school, grace, and deferment. |
| **Status Rule** | **Auto (Grad Date):** Automatically transitions `In School → Grace → Deferment → Repayment` based on Graduation Month and Grace Period.<br>**Active Repayment / In School / Grace Period / Deferment:** Manual override for loans with a separate timeline (e.g., private loans already in repayment). |
| **Principal ($)** | Current unpaid principal balance of the loan. |
| **APR (%)** | Stated Annual Percentage Rate on the loan before any auto-debit or subsidized relief. |
| **Min Payment ($/mo)** | Required monthly minimum payment once the loan enters active `Repayment` (`$0` is required while in school, grace, or deferment). |
| **Accrued Interest ($)** | Existing unpaid interest that has already accrued on the loan. Payments always satisfy unpaid accrued interest before reducing principal. |
| **Current Daily Interest ($/day)** | Optional override if you want to enter the exact daily interest figure shown on your loan servicer portal. Leave blank to auto-calculate `Principal × APR / 100 / 365.25`. As principal decreases over time, daily interest scales down proportionally. |
| **Disbursement / As-Of Date** | Optional date (`YYYY-MM-DD`) when the loan was disbursed or last had $0 unpaid interest. Used with **Calc Interest to Today** to compute unpaid interest accrued up to today's date. |
| **Auto-compute unpaid accrued interest to today** | When checked alongside a Disbursement / As-Of Date, automatically recomputes unpaid accrued interest from that date up to today's date whenever the simulation runs. |
| **Loan-Specific Extra Deferment (months)** | Additional post-grace deferment months applied only to this specific loan. |

### Output & Table Fields
| Field | Definition |
| :--- | :--- |
| **Effective APR** | The actual interest rate currently accruing on a loan in a given month (`0.00%` for deferred subsidized loans; `Stated APR − Autopay Reduction` for active repayment loans when Autopay is enabled). |
| **Daily Rate ($/d)** | The daily dollar interest charge for that month (`$0.00/d` if subsidized and deferred; scales down each month as principal shrinks). |
| **Min Due** | Required minimum payment due for that loan in that month (`$0` if in school/grace/deferment). |
| **Extra Avalanche** | Surplus budget (`Monthly Budget − Total Required Minimums`) directed to the highest effective-APR loan (`★`). |
| **Subsidized Covered** | Interest prevented/covered by the federal government while a subsidized loan is in school, grace, or deferment. |
| **Interest Saved / Months Saved** | Total dollars of interest and months of payments saved by using your Debt Avalanche budget instead of paying only required minimums. |
