# ZincBank: the names on the page

Every button and box in ZincBank has a hidden name, called its `data-testid`. Think of the barcode on a package.
The color, the words and the place on the page can change. The barcode stays the same, so tests look for it.
`PRD.md` says what the bank must do. This page says what each part is called.

## Sign in (`/login`)

| What you see | Its name |
|---|---|
| The whole sign-in page | `login-page` |
| Email box | `login-email-input` |
| Password box | `login-password-input` |
| "Sign in" button | `login-submit` |
| Error message | `login-error` |
| "Open an account" link | `login-apply-link` |

## Dashboard (`/dashboard`)

| What you see | Its name |
|---|---|
| "Welcome" line with your first name | `dashboard-welcome` |
| Total deposit balance | `dashboard-total-deposit` |
| "Move money" link | `dashboard-quick-transfer` |

## Move money between your own accounts (`/move-money`)

| What you see | Its name |
|---|---|
| "From" account | `transfer-from` |
| "To" account | `transfer-to` |
| Amount in dollars | `transfer-amount` |
| Memo | `transfer-memo` |
| "Transfer" button | `transfer-submit` |
| Message after you press it | `transfer-result` |

## Send money to someone else (`/move-money`)

| What you see | Its name |
|---|---|
| Recipient email | `p2p-recipient-email` |
| "Find" button | `p2p-lookup` |
| Amount in dollars | `p2p-amount` |
| "Review" button | `p2p-review` |
| "Send" button | `p2p-confirm` |
| Message after you send | `p2p-result` |

## Menu (every page after you sign in)

| What you see | Its name |
|---|---|
| Dashboard | `nav-dashboard` |
| Move money | `nav-move-money` |
| Transactions | `nav-transactions` |
| Sign out | `nav-signout` |
