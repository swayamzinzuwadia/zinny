# The Zinny API for your website

Your institute's website already signs students up and takes their fees. This API lets it tell Zinny, so each student gets a student ID, a seat in the right batch and a way into their classes, with nobody typing anything twice.

There are four calls:

| Call | What it does |
|---|---|
| `PUT /api/v1/students/{ref}` | Send a student |
| `PUT /api/v1/orders/{ref}` | Send an order the student has paid |
| `GET /api/v1/courses` | List the courses and batches you can sell |
| `POST /api/v1/students/{ref}/sign-in-link` | Get a one-time link that signs the student in to their classes |

In the examples, `https://ZINNY` stands for the address you open Zinny at, and `{ref}` is your own website's ID for the student or the order (your site's user ID, your order number). Zinny remembers it, so you never have to store a Zinny ID.

## Before you start

**Make a key.** In Zinny, open Settings, Website connection, and make a key. It is shown once; copy it then.

- A **live** key starts with `zk_live_`. What it sends is saved.
- A **test** key starts with `zk_test_`. Zinny checks the call and answers exactly as a live key would, and saves nothing. Use it while you build.

**Send the key with every call**, as a header. Call from your server (PHP, a cron job, a webhook handler), never from the student's browser: anyone who can read the page could copy the key.

```
Authorization: Bearer zk_live_…
```

**Check it works:**

```bash
curl https://ZINNY/api/v1/ping -H "Authorization: Bearer $ZINNY_KEY"
```

```json
{ "data": { "institute": "Sahyog Coaching Classes", "mode": "live" }, "mode": "live" }
```

### What every answer looks like

Success is always `{ "data": …, "mode": "live" | "test" }` with status 200.

A refusal is always:

```json
{ "error": { "code": "invalid", "message": "Some fields are missing or wrong. See details.", "details": [{ "field": "email", "message": "Send a valid email address." }] } }
```

`code` is for your program and never changes. `message` is a sentence a person can act on. `details` is there when it helps.

### Sending bodies

Bodies are JSON (`Content-Type: application/json`), at most 256 KB. Money is a whole number of **paise** (₹18,000 is `1800000`). Times are ISO 8601 with a time zone (`2026-12-02T10:15:00+05:30`). A field Zinny doesn't know is refused, so a typing mistake never passes silently.

### Sending something twice is safe

Networks fail. If you aren't sure a call arrived, send it again.

- `PUT` calls are safe by themselves: the same student `ref` updates that student, and the same order `ref` changes nothing and answers with how the order stands now.
- You may also send an `Idempotency-Key` header (any text up to 200 characters that is unique to this attempt, such as your order number plus a counter). A repeat with the same key gets the first answer back, with the header `Idempotent-Replayed: true`. Answers are kept for a day.

### Errors every call can give

| Status | `code` | Meaning | What to do |
|---|---|---|---|
| 401 | `unauthorized` | No key was sent | Add the `Authorization` header |
| 401 | `invalid_key` | The key isn't valid, or was revoked | Make a new key in Settings, Website connection |
| 400 | `cookie_not_allowed` | The call came from a signed-in browser | Call from your server, with the key alone |
| 403 | `institute_unavailable` | The institute isn't active on Zinny | Write to Zinny support |
| 404 | `not_found` | No such address | Check the address |
| 405 | `method_not_allowed` | Wrong method for this address | Use the method shown here |
| 413 | `too_large` | The body is over 256 KB | Send less |
| 415 | `unsupported_media_type` | The body isn't marked as JSON | Send `Content-Type: application/json` |
| 400 | `invalid_json` | The body isn't valid JSON | Fix the JSON |
| 422 | `invalid` | A field is missing or wrong | Read `details`, fix, send again |
| 409 | `request_in_progress` | The first call with this `Idempotency-Key` is still running | Wait a few seconds, send again |
| 409 | `idempotency_key_reused` | This `Idempotency-Key` was used for a different request | Use a new key for each new request |
| 429 | `rate_limited` | Too many calls too quickly (300 a minute for each call) | Wait for the seconds in `Retry-After` |
| 429 | `too_many_attempts` | Many calls with keys that don't exist came from your network | Check the key, wait a few minutes |
| 500 | `internal` | Something went wrong on Zinny's side | Send again in a minute |

## 1. Send a student

`PUT /api/v1/students/{ref}`

Call this when someone signs up on your website. Zinny makes the student's record and their student ID. Call it again with the same `ref` whenever their details change.

| Field | | |
|---|---|---|
| `name` | required | Full name |
| `email` | required | The student's email. Each student needs their own. |
| `mobile` | optional | With the country code (`+919820011001`), or a 10-digit Indian number |
| `guardian_name`, `guardian_mobile` | optional | A parent or guardian |
| `school`, `city` | optional | |
| `extra` | optional | Anything else you hold, as an object. Zinny keeps it and shows it as it came. |

```bash
curl -X PUT https://ZINNY/api/v1/students/1042 \
  -H "Authorization: Bearer $ZINNY_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Riya Shah",
    "email": "riya.shah@example.com",
    "mobile": "+919820011001",
    "guardian_name": "Meena Shah",
    "city": "Mumbai",
    "extra": { "board": "CBSE", "class": 11 }
  }'
```

```json
{
  "data": { "ref": "1042", "student_id": "SCC/26/0042", "created": true, "name": "Riya Shah", "status": "active" },
  "mode": "live"
}
```

`student_id` is the ID Zinny gave them; show it on your website if you like. `created` is `false` when you had already sent this student.

Three things to know:

- **Sending again changes only your institute's record.** If the student has since changed their own name or email inside Zinny, their sign-in stays as they set it.
- **This answer never says whether an email already had a Zinny account**: it is the same either way. If it had one, the student's sign-in link (call 4) asks them to sign in to it themselves the first time, so a website can never open an account somebody already held.
- **No email is sent.** The student comes in through your "Go to my classes" button (call 4).

| Status | `code` | Meaning |
|---|---|---|
| 422 | `invalid` | A field is missing or wrong, or the mobile isn't a number Zinny can use |
| 409 | `email_in_use` | Another of your students (named in the message) already uses this email |
| 409 | `student_erased` | This person asked your institute to erase their details. Zinny keeps none for them and won't take them back from the website |

## 2. Send an order

`PUT /api/v1/orders/{ref}`

Call this when a student has paid, after sending the student. `{ref}` is your order number.

| Field | | |
|---|---|---|
| `student_ref` | required | The `ref` you sent the student with |
| `course_id` | required | Your website's own ID for the course (a product ID) |
| `course_name` | required | The course's name as your website shows it |
| `amount_paise` | required | What the student paid in all, tax included, in paise |
| `tax_paise` | optional | The tax inside that amount, in paise. Leave out if you don't split it. |
| `payment_ref` | optional | Your payment gateway's reference for the payment |
| `paid_at` | required | When it was paid |

```bash
curl -X PUT https://ZINNY/api/v1/orders/WC-5531 \
  -H "Authorization: Bearer $ZINNY_KEY" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: WC-5531-1" \
  -d '{
    "student_ref": "1042",
    "course_id": "218",
    "course_name": "JEE Main 2027 (Morning)",
    "amount_paise": 1800000,
    "payment_ref": "pay_Nx81kQ2",
    "paid_at": "2026-12-02T10:15:00+05:30"
  }'
```

The answer says plainly whether the student has a seat.

Placed:

```json
{
  "data": {
    "ref": "WC-5531",
    "created": true,
    "status": "placed",
    "message": "Riya Shah is placed in JEE Main 2027, Morning.",
    "student": { "ref": "1042", "student_id": "SCC/26/0042" },
    "batch": { "id": "0b6f…", "name": "Morning", "course": "JEE Main 2027" },
    "waiting": null
  },
  "mode": "live"
}
```

Waiting:

```json
{
  "data": {
    "ref": "WC-5532",
    "created": true,
    "status": "waiting",
    "message": "Arjun Mehta is waiting in Arrivals. Paid ₹20,000. The fee is ₹18,000.",
    "student": { "ref": "1043", "student_id": "SCC/26/0043" },
    "batch": null,
    "waiting": { "reason": "amount_differs", "message": "Paid ₹20,000. The fee is ₹18,000." }
  },
  "mode": "live"
}
```

**A paid order is never refused because of a seat.** The student has paid, so Zinny always records the order. If it can't place them by itself they wait in Arrivals, where the institute's staff place them with one tap.

You don't tell Zinny which batch. The first time an order names a course, the course appears in Zinny under Settings, Website connection, and the institute chooses once: put its students in a batch, or ask each time. A student is placed by rule only when the course is matched to a batch, the amount paid equals the fee, the batch has a free seat, and it doesn't clash with a batch the student is already in. Otherwise `waiting.reason` is one of:

| `reason` | Meaning |
|---|---|
| `not_matched` | The institute hasn't matched this course to a batch, or chose to place its students by hand |
| `amount_differs` | The amount paid isn't the course's fee |
| `batch_full` | The matched batch has no free seat |
| `clash` | The matched batch meets at the same time as a batch the student is already in (the message names it) |
| `batch_closed` | The matched batch is no longer open for new students |
| `already_enrolled` | The student already studies this course |

The fee is met when the course's fee in Zinny equals `amount_paise`, or equals `amount_paise` minus `tax_paise`.

| Status | `code` | Meaning |
|---|---|---|
| 404 | `student_not_found` | No student with that `student_ref`. Send the student first. |
| 409 | `student_erased` | This person asked your institute to erase their details, so no order is recorded for them |
| 422 | `invalid` | A field is missing or wrong (amounts are whole paise; tax can't exceed the amount; the paid time can't be in the future) |
| 409 | `external_ref_reused` | This order `ref` was already used for a different student, course or amount |

## 3. List courses

`GET /api/v1/courses`

The institute's published courses and the batches a student could join today, so your website can show real fees, timings and seats.

```bash
curl https://ZINNY/api/v1/courses -H "Authorization: Bearer $ZINNY_KEY"
```

```json
{
  "data": [
    {
      "id": "7c1d…",
      "title": "JEE Main 2027",
      "description": "Two-year classroom programme.",
      "fee_paise": 1800000,
      "tax_percent": 18,
      "batches": [
        {
          "id": "0b6f…",
          "name": "Morning",
          "starts_on": "2027-01-04",
          "ends_on": "2027-12-18",
          "timings": "Mon, Wed, Fri, 7 am to 9 am",
          "slots": [{ "weekday": 1, "start": "07:00", "end": "09:00" }, { "weekday": 3, "start": "07:00", "end": "09:00" }, { "weekday": 5, "start": "07:00", "end": "09:00" }],
          "seats": 30,
          "seats_left": 8
        }
      ]
    }
  ],
  "mode": "live"
}
```

`fee_paise` is the fee before tax; `tax_percent` is the tax the institute adds (0 if none). `weekday` is 1 for Monday to 7 for Sunday, and times are in the institute's own time zone. Seats change as students join, so don't keep this list for more than a few minutes.

## 4. Get a sign-in link

`POST /api/v1/students/{ref}/sign-in-link` (no body)

Returns a link that signs the student in to their classes on Zinny without a second password. It works **once**, for **one minute**, so ask for it at the moment the student clicks and send their browser straight to it. Never show it on a page, email it or store it.

```bash
curl -X POST https://ZINNY/api/v1/students/1042/sign-in-link -H "Authorization: Bearer $ZINNY_KEY"
```

```json
{ "data": { "url": "https://ZINNY/enter/3fK…", "expires_at": "2026-12-02T10:16:00.000Z" }, "mode": "live" }
```

The first time, the student confirms their mobile number with a code and reads how their details are used. After that they can also sign in to Zinny directly. With a test key the link is made up and opens nothing.

| Status | `code` | Meaning |
|---|---|---|
| 404 | `student_not_found` | No student with that `ref`. Send the student first. |
| 409 | `student_left` | The institute has marked this student as left |
| 429 | `rate_limited` | More than 120 links a minute |

## A short PHP example

Plain PHP with cURL; it works the same in any PHP site.

```php
<?php
// Keep the key outside your web root or in wp-config.php. Never print it.
define('ZINNY_URL', 'https://ZINNY/api/v1');
define('ZINNY_KEY', getenv('ZINNY_KEY'));

function zinny(string $method, string $path, ?array $body = null, ?string $idempotencyKey = null): array {
    $headers = ['Authorization: Bearer ' . ZINNY_KEY];
    $ch = curl_init(ZINNY_URL . $path);
    curl_setopt($ch, CURLOPT_CUSTOMREQUEST, $method);
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_TIMEOUT, 15);
    if ($body !== null) {
        $headers[] = 'Content-Type: application/json';
        curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($body));
    }
    if ($idempotencyKey !== null) {
        $headers[] = 'Idempotency-Key: ' . $idempotencyKey;
    }
    curl_setopt($ch, CURLOPT_HTTPHEADER, $headers);
    $raw = curl_exec($ch);
    $status = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    $json = json_decode($raw ?: '{}', true) ?: [];
    if ($status !== 200) {
        // $json['error']['code'] is for your code; $json['error']['message'] is for your log.
        throw new RuntimeException($json['error']['message'] ?? 'Zinny did not answer', $status);
    }
    return $json['data'];
}

// When a student signs up:
$student = zinny('PUT', '/students/' . rawurlencode((string) $userId), [
    'name'   => $fullName,
    'email'  => $email,
    'mobile' => $mobile,
]);
// $student['student_id'] is "SCC/26/0042".

// When their payment succeeds:
$order = zinny('PUT', '/orders/' . rawurlencode($orderNumber), [
    'student_ref'  => (string) $userId,
    'course_id'    => (string) $productId,
    'course_name'  => $productName,
    'amount_paise' => (int) round($amountInRupees * 100),
    'payment_ref'  => $gatewayPaymentId,
    'paid_at'      => date('c', $paidTimestamp),
], $orderNumber . '-1');

if ($order['status'] === 'placed') {
    // "Riya Shah is placed in JEE Main 2027, Morning."
} else {
    // The institute's staff will place them. $order['waiting']['message'] says why.
}
```

If a call fails with a status of 500 or more, or times out, send it again later; it is safe. Don't retry a 4xx without changing something.

## The "Go to my classes" button

Put a button on the page a signed-in student sees (their account page, the order confirmation). It points at a small page **on your own website**, which asks Zinny for the link and redirects.

The button:

```html
<a href="/go-to-my-classes.php" class="button">Go to my classes</a>
```

`go-to-my-classes.php`, using the `zinny()` function above:

```php
<?php
require __DIR__ . '/zinny.php';

// Use your own sign-in to know who is asking. Never take the student's ID from the address.
$userId = my_signed_in_user_id();
if (!$userId) {
    header('Location: /login');
    exit;
}

try {
    $link = zinny('POST', '/students/' . rawurlencode((string) $userId) . '/sign-in-link');
    header('Cache-Control: no-store');
    header('Location: ' . $link['url']);
} catch (RuntimeException $e) {
    http_response_code(502);
    echo 'We could not open your classes just now. Please try again in a minute.';
}
exit;
```

Three rules keep this safe:

1. Ask for the link only when the student clicks, and redirect at once. It stops working after a minute.
2. Decide who the student is from your own sign-in, on your server.
3. Keep the key on the server. It must never reach the browser.

## Trying it without saving anything

Make a test key and run the same calls. Each answer says what would happen (`"mode": "test"`): the student ID that would be given, whether the order would be placed or wait and why. Nothing is saved, so a student or an order sent with a test key is not there afterwards.

Because the student from a test call isn't saved, a test order for that student answers as it would for a student who has just signed up, and says so in a `note`. (A live order for a student Zinny doesn't have is refused with `student_not_found`.) A sign-in link asked for with a test key needs a student who was sent with a live key.

## Loading students from before you connected

Students who signed up before the website was connected can be loaded in one go: Users, Students, Import, with a CSV that includes your website's student ID and their order. The columns are described on that page.
