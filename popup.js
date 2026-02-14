// popup.js

document.addEventListener('DOMContentLoaded', () => {
    // UI Elements
    const scheduleBtn = document.getElementById('scheduleBtn');
    const tabs = document.querySelectorAll('.tab');
    const tabContents = document.querySelectorAll('.tab-content');
    const clearHistoryBtn = document.getElementById('clearHistoryBtn');

    // Initialize Default Time (Now + 2 mins)
    const initDefaultTime = () => {
        const now = new Date();
        now.setMinutes(now.getMinutes() + 2);
        const tzOffset = now.getTimezoneOffset() * 60000;
        const localISOTime = new Date(now - tzOffset).toISOString().slice(0, 16);
        document.getElementById('scheduledTime').value = localISOTime;
    };
    initDefaultTime();

    // Data Loading
    const refreshData = (target) => {
        if (target === 'tasks') loadTasks();
        if (target === 'history') loadHistory();
    };
    loadTasks();
    loadHistory();

    // Tab Logic
    tabs.forEach(tab => {
        tab.addEventListener('click', () => {
            const target = tab.getAttribute('data-tab');

            tabs.forEach(t => t.classList.toggle('active', t === tab));
            tabContents.forEach(c => c.classList.toggle('active', c.id === target));

            refreshData(target);
        });
    });

    // Handle Task Scheduling
    scheduleBtn.addEventListener('click', async () => {
        const contactName = document.getElementById('contactName').value.trim();
        const message = document.getElementById('message').value.trim();
        const scheduledTimeInput = document.getElementById('scheduledTime').value;
        const isRecurring = document.getElementById('recurring').checked;

        if (!contactName || !message || !scheduledTimeInput) {
            showStatus('请填写完整必要信息', 'var(--system-red)');
            return;
        }

        const scheduledTime = new Date(scheduledTimeInput).getTime();
        const currentTime = Date.now();

        if (scheduledTime <= currentTime) {
            showStatus('时间必须在未来', 'var(--system-red)');
            return;
        }

        const taskId = `wa-auto-send-${Date.now()}`;

        // Attachment Processing
        let attachmentData = null;
        const fileInput = document.getElementById('attachment');
        if (fileInput.files.length > 0) {
            try {
                attachmentData = await readFileAsBase64(fileInput.files[0]);
            } catch (err) {
                showStatus('附件读取失败', 'var(--system-red)');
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

        chrome.storage.local.set({ [taskId]: taskData }, () => {
            const delayInMinutes = Math.max((scheduledTime - currentTime) / 60000, 0.1);
            const alarmInfo = { delayInMinutes };

            if (isRecurring) alarmInfo.periodInMinutes = 1440; // 24H

            chrome.alarms.create(taskId, alarmInfo);

            showStatus('✅ 任务已设定', 'var(--system-green)');

            // Auto switch to tasks tab after 1s
            setTimeout(() => {
                document.querySelector('.tab[data-tab="tasks"]').click();
            }, 800);
        });
    });

    // Clear History
    clearHistoryBtn.addEventListener('click', () => {
        if (confirm('确定清空所有发送记录吗？')) {
            chrome.storage.local.remove('history', loadHistory);
        }
    });
});

function loadTasks() {
    const listDiv = document.getElementById('taskList');
    listDiv.innerHTML = '<div class="empty-list">正在加载...</div>';

    chrome.storage.local.get(null, (items) => {
        const tasks = Object.values(items).filter(item => item && item.id && item.id.startsWith('wa-auto-send-'));

        if (tasks.length === 0) {
            listDiv.innerHTML = '<div class="empty-list">暂无定时任务</div>';
            return;
        }

        const promises = tasks.map(task => {
            return new Promise(resolve => {
                chrome.alarms.get(task.id, (alarm) => resolve({ task, alarm }));
            });
        });

        Promise.all(promises).then(results => {
            listDiv.innerHTML = '';
            results.sort((a, b) => {
                const tA = a.alarm ? a.alarm.scheduledTime : a.task.scheduledTime;
                const tB = b.alarm ? b.alarm.scheduledTime : b.task.scheduledTime;
                return tA - tB;
            });

            results.forEach(({ task, alarm }) => {
                const div = document.createElement('div');
                div.className = 'task-item';

                // Show localized time without seconds for cleaner look
                const nextTime = alarm ? new Date(alarm.scheduledTime).toLocaleString([], {
                    month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit'
                }) : '已过期';

                const recurBadge = task.recurring ? '<span class="recur-badge">每日重复</span>' : '';

                div.innerHTML = `
                    <div class="task-info">
                        <div class="task-title">
                            ${task.contactName} ${recurBadge}
                        </div>
                        <div class="task-subtitle">下次发送: ${nextTime}</div>
                        <div class="task-preview" title="${task.message}">${task.message}</div>
                    </div>
                    <button class="delete-btn" data-id="${task.id}">删除</button>
                `;
                listDiv.appendChild(div);
            });

            listDiv.querySelectorAll('.delete-btn').forEach(btn => {
                btn.onclick = () => deleteTask(btn.getAttribute('data-id'));
            });
        });
    });
}

function deleteTask(taskId) {
    if (confirm('确定删除此任务？')) {
        chrome.alarms.clear(taskId, () => {
            chrome.storage.local.remove(taskId, loadTasks);
        });
    }
}

function loadHistory() {
    const listDiv = document.getElementById('historyList');
    listDiv.innerHTML = '<div class="empty-list">正在加载...</div>';

    chrome.storage.local.get('history', (result) => {
        const history = result.history || [];
        listDiv.innerHTML = '';

        if (history.length === 0) {
            listDiv.innerHTML = '<div class="empty-list">暂无发送记录</div>';
            return;
        }

        [...history].reverse().forEach(item => {
            const div = document.createElement('div');
            div.className = 'history-item';

            const timeStr = new Date(item.timestamp).toLocaleString([], {
                month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit'
            });
            const isSuccess = item.status === 'success';
            const badgeClass = isSuccess ? 'status-success' : 'status-failed';
            const statusText = isSuccess ? '已发送' : '失败';

            div.innerHTML = `
                <div class="task-info">
                    <div class="task-title">
                        ${item.contactName} 
                        <span class="status-badge ${badgeClass}">${statusText}</span>
                    </div>
                    <div class="task-subtitle">${timeStr}</div>
                    ${item.error ? `<div class="task-preview" style="background:#fee2e2; color:#991b1b;">${item.error}</div>` : ''}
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
    setTimeout(() => { statusDiv.textContent = ''; }, 3000);
}
