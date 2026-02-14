// popup.js

document.addEventListener('DOMContentLoaded', () => {
    // UI Elements
    const scheduleBtn = document.getElementById('scheduleBtn');
    const tabs = document.querySelectorAll('.tab');
    const tabContents = document.querySelectorAll('.tab-content');
    const clearHistoryBtn = document.getElementById('clearHistoryBtn');

    // Initialize Default Time
    const now = new Date();
    now.setMinutes(now.getMinutes() + 2);
    // Handle timezone offset for datetime-local input
    const timeString = new Date(now.getTime() - (now.getTimezoneOffset() * 60000)).toISOString().slice(0, 16);
    document.getElementById('scheduledTime').value = timeString;

    // Load initial data
    loadTasks();
    loadHistory();

    // Tab Switching Logic
    tabs.forEach(tab => {
        tab.addEventListener('click', () => {
            tabs.forEach(t => t.classList.remove('active'));
            tabContents.forEach(c => c.classList.remove('active'));

            tab.classList.add('active');
            const target = tab.getAttribute('data-tab');
            document.getElementById(target).classList.add('active');

            if (target === 'tasks') loadTasks();
            if (target === 'history') loadHistory();
        });
    });

    // Schedule Button Click
    scheduleBtn.addEventListener('click', async () => {
        const contactName = document.getElementById('contactName').value.trim();
        const message = document.getElementById('message').value.trim();
        const scheduledTimeInput = document.getElementById('scheduledTime').value;
        const isRecurring = document.getElementById('recurring').checked;

        if (!contactName) {
            showStatus('请输入联系人或群组名称', 'red');
            return;
        }
        if (!message) {
            showStatus('请输入消息内容', 'red');
            return;
        }
        if (!scheduledTimeInput) {
            showStatus('请选择发送时间', 'red');
            return;
        }

        const scheduledTime = new Date(scheduledTimeInput).getTime();
        const currentTime = Date.now();

        if (scheduledTime <= currentTime) {
            showStatus('发送时间必须在未来', 'red');
            return;
        }

        const taskId = `wa-auto-send-${Date.now()}`;

        // Handle Attachment
        let attachmentData = null;
        const fileInput = document.getElementById('attachment');
        if (fileInput.files.length > 0) {
            try {
                attachmentData = await readFileAsBase64(fileInput.files[0]);
            } catch (err) {
                showStatus('读取附件失败: ' + err.message, 'red');
                return;
            }
        }

        const taskData = {
            id: taskId,
            contactName,
            message,
            scheduledTime,
            recurring: isRecurring,
            attachment: attachmentData,
            createdAt: currentTime
        };

        // Save to Storage
        chrome.storage.local.set({ [taskId]: taskData }, () => {
            // Create Alarm
            const delayInMinutes = (scheduledTime - currentTime) / 60000;
            const alarmInfo = { delayInMinutes: Math.max(delayInMinutes, 0.1) }; // Ensure at least small delay

            if (isRecurring) {
                alarmInfo.periodInMinutes = 1440; // 24 hours
            }

            chrome.alarms.create(taskId, alarmInfo);

            showStatus(`任务已设定！${isRecurring ? '每天' : ''}将在 ${new Date(scheduledTime).toLocaleTimeString()} 发送`, 'green');

            // Clear inputs could go here
            // document.getElementById('message').value = '';
        });
    });

    // Clear History Logic
    clearHistoryBtn.addEventListener('click', () => {
        if (confirm('确定要清空所有发送记录吗？')) {
            chrome.storage.local.remove('history', () => {
                loadHistory();
            });
        }
    });
});

// Load and Display Tasks
function loadTasks() {
    const listDiv = document.getElementById('taskList');
    listDiv.innerHTML = '加载中...';

    chrome.storage.local.get(null, (items) => {
        const tasks = Object.values(items).filter(item => item.id && item.id.startsWith('wa-auto-send-'));

        if (tasks.length === 0) {
            listDiv.innerHTML = '<div class="empty-list">暂无定时任务</div>';
            return;
        }

        listDiv.innerHTML = ''; // Clear loading indicator

        // Create promises to get alarm info for each task
        const promises = tasks.map(task => {
            return new Promise(resolve => {
                chrome.alarms.get(task.id, (alarm) => {
                    resolve({ task, alarm });
                });
            });
        });

        Promise.all(promises).then(results => {
            // Sort by next scheduled time
            // If alarm exists, use alarm.scheduledTime, otherwise fallback to task time (which might be old)
            results.sort((a, b) => {
                const timeA = a.alarm ? a.alarm.scheduledTime : a.task.scheduledTime;
                const timeB = b.alarm ? b.alarm.scheduledTime : b.task.scheduledTime;
                return timeA - timeB;
            });

            results.forEach(({ task, alarm }) => {
                const div = document.createElement('div');
                div.className = 'task-item';

                let timeStr = '???';
                if (alarm) {
                    timeStr = new Date(alarm.scheduledTime).toLocaleString();
                } else {
                    timeStr = new Date(task.scheduledTime).toLocaleString() + ' (已失效?)';
                }

                const recurStr = task.recurring ? '<span style="color:blue">[每天]</span> ' : '';

                div.innerHTML = `
                    <div style="flex-grow: 1;">
                        <div><strong>${recurStr}${task.contactName}</strong></div>
                        <div style="font-size: 0.9em; color: #666;">下次发送: ${timeStr}</div>
                        <div style="font-size: 0.8em; color: #888;">${task.message.substring(0, 30)}${task.message.length > 30 ? '...' : ''}</div>
                    </div>
                    <button class="delete-btn" data-id="${task.id}">删除</button>
                `;
                listDiv.appendChild(div);
            });

            // Add Delete Listeners
            document.querySelectorAll('.delete-btn').forEach(btn => {
                btn.addEventListener('click', (e) => {
                    const id = e.target.getAttribute('data-id');
                    deleteTask(id);
                });
            });
        });
    });
}

// Delete Task
function deleteTask(taskId) {
    if (confirm('确定删除此任务？')) {
        chrome.alarms.clear(taskId, (wasCleared) => {
            chrome.storage.local.remove(taskId, () => {
                loadTasks(); // Refresh list
            });
        });
    }
}

// Load and Display History
function loadHistory() {
    const listDiv = document.getElementById('historyList');
    listDiv.innerHTML = '加载中...';

    chrome.storage.local.get('history', (result) => {
        const history = result.history || [];

        listDiv.innerHTML = ''; // Clear loading

        if (history.length === 0) {
            listDiv.innerHTML = '<div class="empty-list">暂无发送记录</div>';
            return;
        }

        // Show newest first
        history.slice().reverse().forEach(item => {
            const div = document.createElement('div');
            div.className = 'history-item';

            const timeStr = new Date(item.timestamp).toLocaleString();
            const statusClass = item.status === 'success' ? 'status-success' : 'status-failed';
            const statusText = item.status === 'success' ? '发送成功' : '失败';

            div.innerHTML = `
                <div>
                    <div><strong>${item.contactName}</strong> <span class="${statusClass}">(${statusText})</span></div>
                    <div style="font-size: 0.9em; color: #666;">${timeStr}</div>
                    ${item.error ? `<div style="font-size: 0.8em; color: red;">${item.error}</div>` : ''}
                </div>
            `;
            listDiv.appendChild(div);
        });
    });
}

function readFileAsBase64(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve({
            name: file.name,
            type: file.type,
            dataUrl: reader.result
        });
        reader.onerror = reject;
        reader.readAsDataURL(file);
    });
}

function showStatus(text, color) {
    const statusDiv = document.getElementById('status');
    statusDiv.textContent = text;
    statusDiv.style.color = color;
    setTimeout(() => {
        statusDiv.textContent = '';
    }, 5000);
}
