// DOM Elements
const joinScreen = document.getElementById('join-screen');
const chatScreen = document.getElementById('chat-screen');
const joinForm = document.getElementById('join-form');
const usernameInput = document.getElementById('username-input');
const joinButton = document.getElementById('join-button');
const joinError = document.getElementById('join-error');

const messageForm = document.getElementById('message-form');
const messageInput = document.getElementById('message-input');
const sendButton = document.getElementById('send-button');
const charCounter = document.getElementById('char-counter');
const chatMessages = document.getElementById('chat-messages');
const typingIndicator = document.getElementById('typing-indicator');
const connectionStatus = document.getElementById('connection-status');
const displayUsername = document.getElementById('display-username');
const usersSidebar = document.getElementById('users-sidebar');
const usersList = document.getElementById('users-list');
const onlineCount = document.getElementById('online-count');
const mobileUserCount = document.getElementById('mobile-user-count');
const toggleUsersBtn = document.getElementById('toggle-users-btn');
const themeToggleBtn = document.getElementById('theme-toggle-btn');
const leaveBtn = document.getElementById('leave-btn');

const MAX_MESSAGE_LENGTH = 1000;
const BASE_RECONNECT_MS = 2000;
const MAX_RECONNECT_MS = 15000;

// State
let ws = null;
let currentUsername = '';
let currentClientId = null;
let isJoined = false;
let manualDisconnect = false;
let reconnectTimer = null;
let reconnectAttempts = 0;
let hasShownDisconnectNotice = false;
let typingTimeout = null;
let isCurrentlyTyping = false;

const renderedMessageIds = new Set();
const typingUsers = new Map();

// --- Theme Initialization ---
function initTheme() {
    const saved = localStorage.getItem('chat-theme');
    const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    const theme = saved || (prefersDark ? 'dark' : 'light');
    applyTheme(theme);
}

function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    themeToggleBtn.textContent = theme === 'dark' ? '☀️' : '🌙';
    localStorage.setItem('chat-theme', theme);
}

themeToggleBtn.addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme');
    applyTheme(current === 'dark' ? 'light' : 'dark');
});

initTheme();

// --- Mobile Users Sidebar Toggle ---
toggleUsersBtn.addEventListener('click', () => {
    usersSidebar.classList.toggle('open');
});

chatMessages.addEventListener('click', () => {
    usersSidebar.classList.remove('open');
});

// --- Join Screen ---
joinForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const username = usernameInput.value.trim();

    if (!username) {
        showJoinError('Please enter a username.');
        return;
    }

    hideJoinError();
    currentUsername = username;
    manualDisconnect = false;
    joinButton.disabled = true;
    joinButton.textContent = 'Joining...';

    connectWebSocket();
});

leaveBtn.addEventListener('click', () => {
    manualDisconnect = true;
    clearReconnectTimer();
    stopTyping();

    if (ws) {
        ws.close();
        ws = null;
    }

    isJoined = false;
    currentClientId = null;
    currentUsername = '';
    renderedMessageIds.clear();
    typingUsers.clear();
    updateTypingIndicator();
    chatMessages.innerHTML = '';
    usersList.innerHTML = '';
    updateUsersCount(0);

    chatScreen.classList.remove('active');
    joinScreen.classList.add('active');
    joinButton.disabled = false;
    joinButton.textContent = 'Join Chat';
    usernameInput.focus();
});

function showJoinError(message) {
    joinError.textContent = message;
    joinError.hidden = false;
}

function hideJoinError() {
    joinError.textContent = '';
    joinError.hidden = true;
}

// --- WebSocket Connection ---
function getWebSocketUrl() {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const host = window.location.protocol === 'file:' ? 'localhost:3000' : window.location.host;
    return `${protocol}//${host}`;
}

function clearReconnectTimer() {
    if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
    }
}

function connectWebSocket() {
    clearReconnectTimer();

    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
        return;
    }

    ws = new WebSocket(getWebSocketUrl());

    ws.onopen = () => {
        reconnectAttempts = 0;
        hasShownDisconnectNotice = false;
        updateConnectionStatus('connected');
        updateSendButtonState();

        ws.send(JSON.stringify({
            type: 'join',
            username: currentUsername
        }));
    };

    ws.onmessage = (event) => {
        let data;
        try {
            data = JSON.parse(event.data);
        } catch (error) {
            console.error('Error parsing incoming message:', error);
            return;
        }

        switch (data.type) {
            case 'joined':
                handleJoined(data);
                break;
            case 'system':
                appendSystemMessage(data.message);
                break;
            case 'message':
                if (!data.id || !renderedMessageIds.has(data.id)) {
                    if (data.id) {
                        renderedMessageIds.add(data.id);
                    }
                    const isSender = Boolean(currentClientId && data.senderId === currentClientId);
                    appendChatMessage(data, isSender);
                }
                break;
            case 'users':
                renderUsersList(data.users || []);
                break;
            case 'typing':
                handleTypingEvent(data);
                break;
            case 'error':
                handleServerError(data);
                break;
            default:
                break;
        }
    };

    ws.onclose = () => {
        ws = null;
        typingUsers.clear();
        updateTypingIndicator();
        updateSendButtonState();

        if (manualDisconnect) {
            updateConnectionStatus('disconnected');
            return;
        }

        // If rejected before entering chat screen, stop reconnecting
        if (!isJoined) {
            updateConnectionStatus('disconnected');
            joinButton.disabled = false;
            joinButton.textContent = 'Join Chat';
            return;
        }

        updateConnectionStatus('reconnecting');

        if (!hasShownDisconnectNotice) {
            appendSystemMessage('Connection lost. Attempting to reconnect...');
            hasShownDisconnectNotice = true;
        }

        const delay = Math.min(BASE_RECONNECT_MS * Math.pow(2, reconnectAttempts), MAX_RECONNECT_MS);
        reconnectAttempts += 1;

        reconnectTimer = setTimeout(() => {
            connectWebSocket();
        }, delay);
    };

    ws.onerror = (error) => {
        console.error('WebSocket Error:', error);
    };
}

function handleJoined(data) {
    isJoined = true;
    currentClientId = data.clientId;
    currentUsername = data.username;
    displayUsername.textContent = currentUsername;

    hideJoinError();
    joinButton.disabled = false;
    joinButton.textContent = 'Join Chat';

    if (!chatScreen.classList.contains('active')) {
        joinScreen.classList.remove('active');
        chatScreen.classList.add('active');
        messageInput.focus();
    }

    // Load recent message history without duplicating existing messages
    if (Array.isArray(data.history)) {
        for (const msg of data.history) {
            if (msg.id && renderedMessageIds.has(msg.id)) {
                continue;
            }
            if (msg.id) {
                renderedMessageIds.add(msg.id);
            }
            const isSender = Boolean(currentClientId && msg.senderId === currentClientId);
            appendChatMessage(msg, isSender);
        }
    }

    updateSendButtonState();
}

function handleServerError(data) {
    if (!isJoined) {
        showJoinError(data.message || 'Unable to join chat.');
        manualDisconnect = true;
        if (ws) {
            ws.close();
        }
        joinButton.disabled = false;
        joinButton.textContent = 'Join Chat';
        return;
    }

    appendSystemMessage(`Notice: ${data.message}`);
}

// --- Sending Messages & Typing ---
messageForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = messageInput.value.trim();

    if (!text) {
        return;
    }

    if (text.toLowerCase() === '/clear') {
        chatMessages.innerHTML = '';
        renderedMessageIds.clear();
        appendSystemMessage('Chat cleared locally.');
        resetMessageInput();
        return;
    }

    if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({
            type: 'message',
            text
        }));

        stopTyping();
        resetMessageInput();
    }
});

messageInput.addEventListener('input', () => {
    updateCharCounter();
    updateSendButtonState();

    if (!ws || ws.readyState !== WebSocket.OPEN || !isJoined) {
        return;
    }

    const hasText = messageInput.value.trim().length > 0;
    if (hasText && !isCurrentlyTyping) {
        isCurrentlyTyping = true;
        ws.send(JSON.stringify({ type: 'typing', isTyping: true }));
    }

    clearTimeout(typingTimeout);
    if (hasText) {
        typingTimeout = setTimeout(() => {
            stopTyping();
        }, 1500);
    } else {
        stopTyping();
    }
});

function stopTyping() {
    clearTimeout(typingTimeout);
    if (isCurrentlyTyping) {
        isCurrentlyTyping = false;
        if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'typing', isTyping: false }));
        }
    }
}

function resetMessageInput() {
    messageInput.value = '';
    updateCharCounter();
    updateSendButtonState();
    messageInput.focus();
}

function updateCharCounter() {
    const len = messageInput.value.length;
    charCounter.textContent = `${len}/${MAX_MESSAGE_LENGTH}`;
    charCounter.classList.toggle('limit', len >= MAX_MESSAGE_LENGTH);
}

function updateSendButtonState() {
    const isConnected = Boolean(ws && ws.readyState === WebSocket.OPEN);
    const hasText = messageInput.value.trim().length > 0;
    sendButton.disabled = !(isConnected && hasText);
}

// --- UI Rendering Helpers ---
function updateConnectionStatus(state) {
    if (state === 'connected') {
        connectionStatus.textContent = 'Connected';
        connectionStatus.className = 'status connected';
    } else if (state === 'reconnecting') {
        connectionStatus.textContent = 'Reconnecting...';
        connectionStatus.className = 'status reconnecting';
    } else {
        connectionStatus.textContent = 'Disconnected';
        connectionStatus.className = 'status disconnected';
    }
}

function renderUsersList(users) {
    usersList.innerHTML = '';
    updateUsersCount(users.length);

    for (const user of users) {
        const li = document.createElement('li');
        li.className = `user-item${user.id === currentClientId ? ' self' : ''}`;

        const dot = document.createElement('span');
        dot.className = 'user-dot';

        const name = document.createElement('span');
        name.textContent = user.id === currentClientId ? `${user.username} (you)` : user.username;

        li.appendChild(dot);
        li.appendChild(name);
        usersList.appendChild(li);
    }
}

function updateUsersCount(count) {
    onlineCount.textContent = String(count);
    mobileUserCount.textContent = String(count);
}

function handleTypingEvent(data) {
    if (!data.clientId || data.clientId === currentClientId) {
        return;
    }

    if (data.isTyping) {
        typingUsers.set(data.clientId, data.username);
    } else {
        typingUsers.delete(data.clientId);
    }

    updateTypingIndicator();
}

function updateTypingIndicator() {
    const names = Array.from(typingUsers.values());
    if (names.length === 0) {
        typingIndicator.textContent = '';
    } else if (names.length === 1) {
        typingIndicator.textContent = `${names[0]} is typing...`;
    } else if (names.length === 2) {
        typingIndicator.textContent = `${names[0]} and ${names[1]} are typing...`;
    } else {
        typingIndicator.textContent = `${names.length} people are typing...`;
    }
}

function formatTimestamp(isoString) {
    const date = isoString ? new Date(isoString) : new Date();
    if (Number.isNaN(date.getTime())) {
        return '';
    }
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function appendSystemMessage(text) {
    const div = document.createElement('div');
    div.className = 'system-message';
    div.textContent = text;

    chatMessages.appendChild(div);
    scrollToBottom();
}

function appendChatMessage(data, isSender) {
    const wrapper = document.createElement('div');
    const classes = ['message-wrapper', isSender ? 'sender' : 'receiver'];
    if (data.isBot) {
        classes.push('bot');
    }
    wrapper.className = classes.join(' ');

    const messageDiv = document.createElement('div');
    messageDiv.className = 'message';

    const senderDiv = document.createElement('div');
    senderDiv.className = 'message-sender';
    senderDiv.textContent = data.username;

    const contentDiv = document.createElement('div');
    contentDiv.className = 'message-content';
    contentDiv.textContent = data.text;

    const timeDiv = document.createElement('div');
    timeDiv.className = 'message-time';
    timeDiv.textContent = formatTimestamp(data.timestamp);

    contentDiv.appendChild(timeDiv);
    messageDiv.appendChild(senderDiv);
    messageDiv.appendChild(contentDiv);
    wrapper.appendChild(messageDiv);

    chatMessages.appendChild(wrapper);
    scrollToBottom();
}

function scrollToBottom() {
    chatMessages.scrollTop = chatMessages.scrollHeight;
}
