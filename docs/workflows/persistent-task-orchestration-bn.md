# Persistent Task Orchestration — ব্যবহার নির্দেশিকা

## ডিফল্ট আচরণ

SpecWeft OpenCode plugin প্রতিটি non-empty task prompt-কে স্থায়ী project-scoped FIFO queue-তে যুক্ত করে। প্রথম task-ও queue-তে যায়; write/edit/terminal operation করার আগে project execution lease নিতে হবে।

Task A চলার সময় নতুন Task B, C দিলে সেগুলো queue-তে থাকবে। নতুন prompt চলমান task-কে replace বা steer করবে না। একই project-এ এক সময়ে একজন writer কাজ করবে; FIFO sequence অনুযায়ী task চলবে। আলাদা project স্বাধীনভাবে চলতে পারবে।

## ব্যবহারকারীর কমান্ড

### নতুন task queue করা

সাধারণ prompt স্বয়ংক্রিয়ভাবে queue হবে। চাইলে স্পষ্টভাবে লিখতে পারেন:

```text
/queue পরবর্তী feature implement করো
```

### চলমান task-কে clarification দেওয়া

শুধু active task-এর owner session থেকে `/steer` ব্যবহার করুন:

```text
/steer বিদ্যমান API backward-compatible রাখবে; public response shape পরিবর্তন করবে না।
```

এটি active task-এ clarification পাঠাবে; নতুন queue entry তৈরি করবে না। অন্য session থেকে active task steer করা যাবে না।

### চলমান task বাতিল করা

```text
/cancel-active
```

শুধু owner session এই command দিতে পারবে। Task `cancelled` হবে; অসম্পূর্ণ কাজকে কখনো completed ধরা হবে না। Prefix-এর পরে বিকল্প কাজও দেওয়া যায়:

```text
/cancel-active বর্তমান পদ্ধতি বন্ধ করে অনুমোদিত বিকল্পটি implement করো।
```

নতুন কাজের জন্য cancellation নয়, সাধারণত queue ব্যবহার করুন।

## Model বা provider পরিবর্তন

OpenCode-এর context hook active task চলাকালে provider/model পরিবর্তন শনাক্ত করলে SpecWeft checkpoint সংরক্ষণ করে `switch-pending` করবে এবং project lease ধরে রাখবে। Replacement model checkpoint ও বর্তমান Git diff যাচাই করে সঠিক SHA-256 hash দিয়ে `made-in-zinjira.queue.resume_ack` না করা পর্যন্ত write/terminal tool বন্ধ থাকবে।

যাচাইয়ের ধাপ:

1. Checkpoint ও বর্তমান Git diff পড়ুন।
2. সম্পন্ন ধাপ, বাকি ধাপ, পরিবর্তিত file, test result এবং পরবর্তী নির্দিষ্ট action যাচাই করুন।
3. Checkpoint-এর exact SHA-256 hash দিয়ে `made-in-zinjira.queue.resume_ack` কল করুন।

এই guard এড়াতে orchestration state file মুছবেন বা হাতে পরিবর্তন করবেন না।

## Automatic resume

কোনো task স্পষ্টভাবে verified completion ছাড়াই execution শেষ করলে SpecWeft সেটিকে pause করে FIFO queue-তে ফেরত রাখবে। একই task ID পুনরায় চালুর জন্য একই OpenCode session-কে nudge করবে। পরবর্তী model-কে edit শুরুর আগে checkpoint ও বর্তমান workspace মিলিয়ে নিতে হবে।

পুরোনো session না থাকলে বা resume prompt পাঠানো না গেলে task durable queue-তে থাকবে; manual recovery প্রয়োজন হবে। Owner process জীবিত থাকতে পারে—এমন অবস্থায় lease স্বয়ংক্রিয়ভাবে অন্য session-কে দেওয়া হবে না।

## সীমাবদ্ধতা

- Queue ও lease OpenCode project ID-ভিত্তিক; শুধু terminal tab-ভিত্তিক নয়।
- Plugin OpenCode V2 session-কে সুরক্ষা দেয়। আলাদা Codex/Claude application-এর model switch OpenCode plugin intercept করতে পারে না; সেখানে SpecWeft MCP prepare-switch/resume-ack ব্যবহার করতে হবে।
- Codex/Claude/OpenCode native session-resume capability flag বাস্তব CLI E2E যাচাই না হওয়া পর্যন্ত disabled থাকবে। নিরাপদ fallback হলো checkpoint থেকে deterministic reconstruction।
- Plugin discovery ও unit/integration test বাস্তব দুই-session Desktop E2E-এর বিকল্প নয়। সেই release gate পাস না হওয়া পর্যন্ত global activation করবেন না।
- স্বয়ংক্রিয় commit, push, merge, tag বা release হয় না।
