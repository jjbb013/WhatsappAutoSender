# WhatsApp Web Automation Extension - Implementation Plan

## Goal Description
Create a Chrome Extension that automates sending scheduled messages (text, images, files) to specific contacts or groups on WhatsApp Web. Key features include background operation without focus theft and support for attachments.

## User Review Required
> [!IMPORTANT]
> **TOS Warning**: Automating WhatsApp is against their Terms of Service. Extensive use, especially for spamming or rapid messaging, can lead to the phone number being banned. This tool should be used responsibly for personal productivity.

> [!WARNING]
> **DOM Stability**: WhatsApp Web updates frequently. Class names and internal DOM structures change. The selectors used in this extension may break and require maintenance.

## Proposed Changes

### Structure
The extension will use Manifest V3.

- **manifest.json**: Permissions (`tabs`, `scripting`, `alarms`, `storage`, `host_permissions: *://web.whatsapp.com/*`).
- **popup.html/js**: UI for the user to input phone number/contact name, message, attachment, and schedule time.
- **background.js (Service Worker)**: Handles scheduling (via `chrome.alarms`) and messaging coordination.
- **content.js**: Injected into `web.whatsapp.com`. Responsible for interacting with the DOM to send messages.

### Logic Flow
1.  **UI**: User opens extension popup, enters "Contact Name", "Message", and "Time".
2.  **Storage**: Data is saved to `chrome.storage.local`.
3.  **Scheduling**: `chrome.alarms` is set for the target time.
4.  **Trigger**:
    -   Alarm fires in `background.js`.
    -   Background checks if WhatsApp Web tab exists.
    -   If yes, sends a message to `content.js` to execute send.
    -   If no, it can optionally create a window (in background) or notify user. (For now, we assume tab is open as per requirements).

### Content Script Strategy (The Hard Part)
To avoid focus theft and ensure React picks up changes:
1.  **Locate Contact**:
    -   Use the Search input box to find the contact.
    -   Simulate real user events (`focus`, `input`, `bubbles: true`).
2.  **Select Chat**:
    -   Click the first result in the list.
3.  **Send Message**:
    -   Find the message input (contenteditable div).
    -   Set text content *and* dispatch `input` events so React state updates.
    -   Find and click the Send button.
4.  **Attachments**:
    -   This is complex. Requires manipulating the `DataTransfer` object on the file input (usually hidden) or paste events.
    -   *Strategy*: We will attempt to simulate a "Paste" event with file data if possible, or directly find the `<input type="file">` if accessible.

## Verification Plan

### Automated Tests
- None possible for external WhatsApp DOM interaction.

### Manual Verification
1.  **Install Extension**: Load unpacked.
2.  **Basic Text**: Open WhatsApp Web, schedule a text 1 min later. Switch tabs. Verify functionality.
3.  **Background**: Minimize browser, wait for schedule.
4.  **Attachment**: user provides image, verify it uploads and sends.
