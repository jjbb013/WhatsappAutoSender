// background.js

// 监听来自 content script 的消息，记录最终执行结果
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'taskCompleted') {
    console.log('Task completed:', request);
    logHistory({
      id: request.taskId,
      contactName: request.contactName,
      message: "See details",
    }, request.status, request.error);
  }
});

// 监听定时任务触发
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name.startsWith('wa-auto-send-')) {
    console.log('Alarm triggered:', alarm.name);

    // 从 storage 中获取任务详情
    chrome.storage.local.get([alarm.name], (result) => {
      const task = result[alarm.name];
      if (task) {
        executeSendTask(task);
      } else {
        console.error('Task not found for alarm:', alarm.name);
        // 如果任务不存在，清除闹钟
        chrome.alarms.clear(alarm.name);
      }
    });
  }
});

async function executeSendTask(task) {
  const tabs = await chrome.tabs.query({ url: "*://web.whatsapp.com/*" });

  if (tabs.length === 0) {
    console.error('WhatsApp Web tab not open. Cannot send message.');
    logHistory(task, 'failed', 'WhatsApp Web 未打开');
    return;
  }

  const targetTab = tabs[0];

  if (targetTab.status !== 'complete') {
    console.log('Tab not complete, waiting...');
    await new Promise(r => setTimeout(r, 3000));
  }

  // 尝试发送消息与重试逻辑
  try {
    await sendMessageWithRetry(targetTab.id, task);
  } catch (error) {
    console.error('Failed to execute task after retry:', error);
    logHistory(task, 'failed', '无法连接到页面: ' + error.message);
  }

  // 处理任务清理
  if (!task.recurring) {
    chrome.storage.local.remove(task.id);
    chrome.alarms.clear(task.id);
  } else {
    console.log('Recurring task, keeping in storage.');
  }
}

function sendMessageWithRetry(tabId, task, retryCount = 0) {
  return new Promise((resolve, reject) => {
    chrome.tabs.sendMessage(tabId, {
      action: "sendMessage",
      data: task
    }, async (response) => {
      if (chrome.runtime.lastError) {
        console.warn('Message send failed:', chrome.runtime.lastError.message);

        // 仅当错误是连接错误且未重试过时尝试注入
        if (retryCount === 0) {
          console.log('Attempting to inject content script...');
          try {
            await chrome.scripting.executeScript({
              target: { tabId: tabId },
              files: ['content.js']
            });

            // 等待脚本初始化
            await new Promise(r => setTimeout(r, 1000));

            // 再次尝试发送
            console.log('Retrying message send...');
            // 注意：这里不用 await 递归调用并返回，因为 content script 注入后
            // 发送消息的回调结构比较复杂，直接再次调用 chrome.tabs.sendMessage 简便点
            chrome.tabs.sendMessage(tabId, {
              action: "sendMessage",
              data: task
            }, (resp2) => {
              if (chrome.runtime.lastError) {
                reject(new Error('Retry failed: ' + chrome.runtime.lastError.message));
              } else {
                console.log('Message sent successfully on retry:', resp2);
                resolve(resp2);
              }
            });
          } catch (scriptError) {
            reject(new Error('Script injection failed: ' + scriptError.message));
          }
        } else {
          reject(new Error(chrome.runtime.lastError.message));
        }
      } else {
        console.log('Message sent successfully:', response);
        resolve(response);
      }
    });
  });
}

function logHistory(task, status, errorMsg = '') {
  const historyItem = {
    taskId: task.id || 'unknown',
    contactName: task.contactName || 'Unknown',
    message: task.message || '',
    timestamp: Date.now(),
    status: status,
    error: errorMsg
  };

  chrome.storage.local.get('history', (result) => {
    const history = result.history || [];
    history.push(historyItem);
    if (history.length > 100) {
      history.shift();
    }
    chrome.storage.local.set({ history: history });
  });
}
