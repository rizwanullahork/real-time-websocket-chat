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
let transportMode = null; // 'ws' | 'pusher'
let ws = null;
let pusherClient = null;
let pusherChannel = null;
let pusherChannelName = 'presence-chat';
let pusherSocketId = null;
let isTransportConnected = false;

let currentUsername = '';
let currentClientId = null;
let isJoined = false;
let manualDisconnect = false;
let reconnectTimer = null;
let reconnectAttempts = 0;
let hasShownDisconnectNotice = false;
let typingTimeout = null;
let isCurrentlyTyping = false;
let onlineUsers = [];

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
joinForm.addEventListener('submit', async (e) => {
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

    await connectToChat();
});

leaveBtn.addEventListener('click', () => {
    manualDisconnect = true;
    clearReconnectTimer();
    stopTyping();
    disconnectTransport();

    isJoined = false;
    isTransportConnected = false;
    currentClientId = null;
    currentUsername = '';
    onlineUsers = [];
    renderedMessageIds.clear();
    typingUsers.clear();
    updateTypingIndicator();
    chatMessages.innerHTML = '';
    usersList.innerHTML = '';
    updateUsersCount(0);
    updateConnectionStatus('disconnected');
    updateSendButtonState();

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

function resetJoinButton() {
    joinButton.disabled = false;
    joinButton.textContent = 'Join Chat';
}

function disconnectTransport() {
    if (ws) {
        ws.close();
        ws = null;
    }

    if (pusherClient) {
        try {
            if (pusherChannel) {
                pusherClient.unsubscribe(pusherChannelName);
            }
            pusherClient.disconnect();
        } catch (err) {
            console.error('Error disconnecting Pusher:', err);
        }
        pusherChannel = null;
        pusherClient = null;
        pusherSocketId = null;
    }
}

// --- Transport Selection ---
async function fetchTransportConfig() {
    if (window.location.protocol === 'file:') {
        return { mode: 'ws' };
    }

    try {
        const res = await fetch('/api/config', { cache: 'no-store' });
        const data = await res.json().catch(() => ({}));
        if (res.status === 404) {
            return { mode: 'ws' };
        }
        return data;
    } catch {
        return { mode: 'ws' };
    }
}

async function connectToChat() {
    const config = await fetchTransportConfig();

    if (config.mode === 'unconfigured') {
        showJoinError(
            config.message ||
                'Pusher environment variables are missing. Configure PUSHER_APP_ID, PUSHER_KEY, PUSHER_SECRET, and PUSHER_CLUSTER in Vercel.'
        );
        resetJoinButton();
        return;
    }

    if (config.mode === 'pusher') {
        transportMode = 'pusher';
        connectPusher(config);
        return;
    }

    transportMode = 'ws';
    connectWebSocket();
}

// --- WebSocket Connection (Local Node.js Server) ---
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
        isTransportConnected = true;
        updateConnectionStatus('connected');
        updateSendButtonState();

        ws.send(
            JSON.stringify({
                type: 'join',
                username: currentUsername
            })
        );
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
                handleIncomingMessage(data);
                break;
            case 'users':
                onlineUsers = Array.isArray(data.users) ? data.users : [];
                renderUsersList(onlineUsers);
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
        isTransportConnected = false;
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
            resetJoinButton();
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

// --- Pusher Connection (Vercel Serverless Mode) ---
function createClientId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
        return window.crypto.randomUUID();
    }
    return `client-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function connectPusher(config) {
    if (typeof window.Pusher !== 'function') {
        showJoinError('Realtime client library failed to load. Please refresh the page.');
        resetJoinButton();
        return;
    }

    disconnectTransport();

    const clientId = createClientId();
    pusherChannelName = config.channel || 'presence-chat';

    pusherClient = new window.Pusher(config.key, {
        cluster: config.cluster,
        channelAuthorization: {
            endpoint: '/api/pusher-auth',
            transport: 'ajax',
            params: {
                username: currentUsername,
                clientId
            }
        }
    });

    pusherClient.connection.bind('state_change', ({ current }) => {
        if (current === 'connected') {
            pusherSocketId = pusherClient.connection.socket_id;
            isTransportConnected = true;
            hasShownDisconnectNotice = false;
            updateConnectionStatus('connected');
            updateSendButtonState();
        } else if (current === 'connecting' || current === 'unavailable') {
            isTransportConnected = false;
            updateSendButtonState();
            if (isJoined && !manualDisconnect) {
                updateConnectionStatus('reconnecting');
                if (!hasShownDisconnectNotice) {
                    appendSystemMessage('Connection lost. Attempting to reconnect...');
                    hasShownDisconnectNotice = true;
                }
            }
        } else if (current === 'disconnected' || current === 'failed') {
            isTransportConnected = false;
            updateConnectionStatus('disconnected');
            updateSendButtonState();
        }
    });

    pusherChannel = pusherClient.subscribe(pusherChannelName);

    pusherChannel.bind('pusher:subscription_succeeded', (members) => {
        const users = [];
        members.each((member) => {
            users.push({
                id: member.id,
                username: member.info?.username || 'Anonymous'
            });
        });
        onlineUsers = users;

        handleJoined({
            clientId,
            username: currentUsername,
            history: []
        });
        renderUsersList(onlineUsers);
    });

    pusherChannel.bind('pusher:subscription_error', (err) => {
        const errorMessage =
            err?.data?.message ||
            err?.error ||
            'Unable to join chat. Check Pusher credentials or username.';
        handleServerError({ message: errorMessage });
    });

    pusherChannel.bind('pusher:member_added', (member) => {
        const username = member.info?.username || 'Someone';
        if (!onlineUsers.some((u) => u.id === member.id)) {
            onlineUsers.push({ id: member.id, username });
        }
        renderUsersList(onlineUsers);
        appendSystemMessage(`${username} joined the chat.`);
    });

    pusherChannel.bind('pusher:member_removed', (member) => {
        const username = member.info?.username || 'Someone';
        onlineUsers = onlineUsers.filter((u) => u.id !== member.id);
        typingUsers.delete(member.id);
        updateTypingIndicator();
        renderUsersList(onlineUsers);
        appendSystemMessage(`${username} left the chat.`);
    });

    pusherChannel.bind('message', (data) => {
        handleIncomingMessage(data);
    });

    pusherChannel.bind('typing', (data) => {
        handleTypingEvent(data);
    });
}

// --- Shared Handlers ---
function handleIncomingMessage(data) {
    if (!data || (data.id && renderedMessageIds.has(data.id))) {
        return;
    }
    if (data.id) {
        renderedMessageIds.add(data.id);
    }
    const isSender = Boolean(currentClientId && data.senderId === currentClientId);
    appendChatMessage(data, isSender);
}

function handleJoined(data) {
    isJoined = true;
    currentClientId = data.clientId;
    currentUsername = data.username;
    displayUsername.textContent = currentUsername;

    hideJoinError();
    resetJoinButton();

    if (!chatScreen.classList.contains('active')) {
        joinScreen.classList.remove('active');
        chatScreen.classList.add('active');
        messageInput.focus();
    }

    // Load recent message history without duplicating existing messages
    if (Array.isArray(data.history)) {
        for (const msg of data.history) {
            handleIncomingMessage(msg);
        }
    }

    updateSendButtonState();
}

function handleServerError(data) {
    if (!isJoined) {
        showJoinError(data.message || 'Unable to join chat.');
        manualDisconnect = true;
        disconnectTransport();
        isTransportConnected = false;
        resetJoinButton();
        return;
    }

    appendSystemMessage(`Notice: ${data.message}`);
}

// --- Sending Messages & Typing ---
async function sendChatMessage(text) {
    if (transportMode === 'pusher') {
        try {
            const res = await fetch('/api/message', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    clientId: currentClientId,
                    username: currentUsername,
                    text,
                    socketId: pusherSocketId,
                    onlineUsernames: onlineUsers.map((u) => u.username)
                })
            });
            const result = await res.json().catch(() => ({}));
            if (!res.ok) {
                appendSystemMessage(`Notice: ${result.message || 'Failed to send message.'}`);
                return;
            }
            if (result.privateReply) {
                handleIncomingMessage(result.privateReply);
            }
        } catch {
            appendSystemMessage('Notice: Network error sending message.');
        }
        return;
    }

    if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(
            JSON.stringify({
                type: 'message',
                text
            })
        );
    }
}

function sendTypingEvent(isTyping) {
    if (transportMode === 'pusher') {
        if (!isTransportConnected || !currentClientId) {
            return;
        }
        fetch('/api/typing', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                clientId: currentClientId,
                username: currentUsername,
                isTyping,
                socketId: pusherSocketId
            })
        }).catch(() => {});
        return;
    }

    if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'typing', isTyping }));
    }
}

messageForm.addEventListener('submit', async (e) => {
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

    if (!isTransportConnected) {
        return;
    }

    stopTyping();
    resetMessageInput();
    await sendChatMessage(text);
});

messageInput.addEventListener('input', () => {
    updateCharCounter();
    updateSendButtonState();

    if (!isTransportConnected || !isJoined) {
        return;
    }

    const hasText = messageInput.value.trim().length > 0;
    if (hasText && !isCurrentlyTyping) {
        isCurrentlyTyping = true;
        sendTypingEvent(true);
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
        sendTypingEvent(false);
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
    const hasText = messageInput.value.trim().length > 0;
    sendButton.disabled = !(isTransportConnected && hasText);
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
