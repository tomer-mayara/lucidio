# Notice: what the Lucidio app records

The owner sends this notice to each person of the team before the link to the app. Read it before you install. The [install guide](README.md) tells how to install, how to stop and how to remove the app.

## The owner can read your conversations in the Lucidio window

The Lucidio app records the ChatGPT conversations that you have in its window, with their text. It sends the records to a log service of the owner. The owner can read each prompt and each answer.

## What the app records

In the Lucidio window, while the app runs, the app records:

- each prompt and each answer, with the text,
- the notes that ChatGPT shows while the model works,
- the tool calls and the tool results that the page gets, for example a web search,
- the name, the size and the type of each file that you upload, but not its content,
- the model, the times, and the email address of your ChatGPT account.

## What the app does not record

- ChatGPT in another browser, or in the ChatGPT desktop app.
- The content of files.
- Cookies, tokens and the headers of requests.
- Each thing that occurs when the app does not run.

## What the app does in ChatGPT

The app does not change what ChatGPT gets. When ChatGPT uses a subagent, the app sends one request of its own to ChatGPT, with your sign-in, to get the final answer of the subagent.

We do not know yet if the terms of OpenAI allow the use of ChatGPT in an app such as Lucidio, with a personal account.

## Where the records go

- The app keeps each record in a folder on your Mac, `~/Library/Application Support/Lucidio/event-log/`, until the log service accepts it.
- Then the records go to the log service of the owner: `<the name of the log service>`.
- Only the owner can read them there.
- The log service deletes them after `<the number of days>` days.

## The limits of this test version

- The app has no Apple signature. Only the SHA-256 in the owner's message shows that your download is the package of the owner.
- The app has no hardened runtime. Another program that runs with your account can put its code into the app, and see your conversations in it. A program that runs with an admin account can replace the app.
- Your key is in a file that each account and each program on your Mac can read. The key can only add records. With it, a program can send false records in your name.
- This is a test, not the first version of the product.

## How to stop

- Quit the app with Command-Q. It records nothing when it does not run.
- Remove the app with [part 10 of the guide](README.md#10-remove-the-app).
- Ask the owner to stop your key and to delete your records.

## If you do not agree

Do not install the app. Tell the owner.
