// content.js
console.log('WhatsApp Auto Sender Content Script Loaded');

// Prevent multiple initializations
if (window.waAutoSenderInitialized) {
    console.log('WhatsApp Auto Sender Content Script already initialized');
} else {
    window.waAutoSenderInitialized = true;
    console.log('WhatsApp Auto Sender Content Script initializing...');

    chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
        if (request.action === "sendMessage") {
            console.log('Received task:', request.data);
            processTask(request.data);
            sendResponse({ status: "received" });
        }
    });
}

async function processTask(task) {
    try {
        // 1. 查找并点击联系人
        await findAndClickContact(task.contactName);

        // 2. 等待聊天框加载
        await sleep(2000);

        // 3. 发送文本消息
        if (task.message) {
            await sendTextMessage(task.message);
        }

        // 4. 发送附件逻辑
        if (task.attachment) {
            await sendAttachment(task.attachment);
        }

        // 任务成功完成，通知后台
        chrome.runtime.sendMessage({
            action: 'taskCompleted',
            taskId: task.id,
            status: 'success',
            contactName: task.contactName
        });

    } catch (error) {
        console.error('Error executing task:', error);
        // 任务失败，通知后台
        chrome.runtime.sendMessage({
            action: 'taskCompleted',
            taskId: task.id,
            status: 'failed',
            contactName: task.contactName,
            error: error.message
        });
    }
}

async function sendAttachment(attachment) {
    console.log('Preparing to send attachment:', attachment.name);

    // 1. 将 Base64 转换回 Blob/File
    const res = await fetch(attachment.dataUrl);
    const blob = await res.blob();
    const file = new File([blob], attachment.name, { type: attachment.type });

    // 2. 找到消息输入框 (main panel)
    const mainPanel = document.getElementById('main');
    if (!mainPanel) throw new Error("Main chat panel not open for attachment");

    // 3. 模拟 Paste 事件
    // WhatsApp Web 允许直接粘贴文件
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(file);

    const pasteEvent = new ClipboardEvent('paste', {
        bubbles: true,
        cancelable: true,
        clipboardData: dataTransfer
    });

    // 聚焦输入框并触发粘贴
    const messageBox = mainPanel.querySelector('footer div[contenteditable="true"]');
    if (messageBox) {
        messageBox.focus();
        messageBox.dispatchEvent(pasteEvent);
        console.log('Dispatching paste event with file');

        // 4. 等待图片预览/发送确认框出现
        await sleep(2000);

        // 5. 点击预览层上的“发送”按钮
        const sendButtonIcon = document.querySelector('span[data-icon="send"]');
        if (sendButtonIcon) {
            const sendButton = sendButtonIcon.closest('div[role="button"]');
            if (sendButton) {
                simulateMouseClick(sendButton);
                console.log('Clicked send button for attachment');
            } else {
                console.warn('Send button container not found for attachment');
            }
        } else {
            // 尝试寻找其他发送按钮标识
            const sendButton = document.querySelector('[aria-label="Send"]');
            if (sendButton) {
                simulateMouseClick(sendButton);
            } else {
                console.warn('Send icon not found for attachment, hitting Enter');
                const enterEvent = new KeyboardEvent('keydown', {
                    bubbles: true, cancelable: true, keyCode: 13, which: 13, key: 'Enter'
                });
                document.activeElement.dispatchEvent(enterEvent);
            }
        }
    } else {
        throw new Error("Message box not found for pasting");
    }
}

async function findAndClickContact(name) {
    console.log(`Searching for contact: ${name}`);

    // WhatsApp 的 DOM 结构经常变，这里需要使用相对稳定的选择器或遍历
    // 侧边栏搜索框通常在左侧

    // 尝试寻找搜索框 (这是一个推测的选择器，可能需要根据实际页面调整)
    // title="搜索或开始新聊天" 是一个常见的属性，但也可能随语言变化
    // 更好的方式是找可编辑的 div, role="textbox"

    const sidePanel = document.getElementById('side');
    if (!sidePanel) throw new Error("Side panel not found");

    // 1. 点击搜索按钮或聚焦搜索框
    // 通常搜索框是是一个 contenteditable 的 div
    const searchInput = sidePanel.querySelector('div[contenteditable="true"]');

    if (searchInput) {
        searchInput.focus();
        // 模拟输入
        document.execCommand('insertText', false, name);
        // 触发输入事件以确保 React 响应
        searchInput.dispatchEvent(new Event('input', { bubbles: true }));

        await sleep(2000); // 等待搜索结果

        // 2. 选择第一个结果
        // 搜索结果列表通常在 side 面板下方
        // 我们寻找包含匹配名称的元素

        // 注意：这是一个简化的查找逻辑，可能需要优化
        const searchResults = sidePanel.querySelectorAll('div[role="listitem"]'); // 或是其他标识
        /* 
           实际上 WhatsApp 的列表项很复杂，我们可以尝试点击坐标，但不可靠。
           更可靠的是查找包含该文本的 span
        */

        let found = false;
        // 使用 XPath 查找包含文本的元素
        const xpath = `//span[@title='${name}']`;
        const result = document.evaluate(xpath, sidePanel, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue;

        if (result) {
            console.log('Found contact by title attribute');
            simulateMouseClick(result);
            found = true;
        } else {
            // 备用方案：查找文本内容
            const allSpans = sidePanel.querySelectorAll('span');
            for (let span of allSpans) {
                if (span.textContent === name) {
                    // 向上找可点击的父元素，或者直接点击 span
                    simulateMouseClick(span);
                    found = true;
                    break;
                }
            }
        }

        if (!found) {
            throw new Error(`Contact ${name} not found in search results`);
        }

    } else {
        throw new Error("Search input not found");
    }
}

async function sendTextMessage(message) {
    console.log('Sending message...');

    // 聊天主窗口
    const mainPanel = document.getElementById('main');
    if (!mainPanel) throw new Error("Main chat panel not open");

    // 查找消息输入框
    const messageBox = mainPanel.querySelector('footer div[contenteditable="true"]');
    if (!messageBox) throw new Error("Message box not found");

    messageBox.focus();

    // 模拟输入
    document.execCommand('insertText', false, message);

    // 确保触发 React 状态更新
    messageBox.dispatchEvent(new Event('input', { bubbles: true }));

    await sleep(500);

    // 模拟按下回车键发送
    const enterEvent = new KeyboardEvent('keydown', {
        bubbles: true, cancelable: true, keyCode: 13, which: 13, key: 'Enter'
    });
    messageBox.dispatchEvent(enterEvent);

    console.log('Message sent (simulated Enter key)');
}

function simulateMouseClick(element) {
    const mouseEvent = new MouseEvent('mousedown', {
        bubbles: true, cancelable: true, view: window
    });
    element.dispatchEvent(mouseEvent);

    const mouseUpEvent = new MouseEvent('mouseup', {
        bubbles: true, cancelable: true, view: window
    });
    element.dispatchEvent(mouseUpEvent);

    const clickEvent = new MouseEvent('click', {
        bubbles: true, cancelable: true, view: window
    });
    element.dispatchEvent(clickEvent);
}

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}
