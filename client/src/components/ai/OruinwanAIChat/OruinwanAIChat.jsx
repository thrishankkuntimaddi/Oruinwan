import { useState, useRef, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../../contexts/AuthContext";
import { aiHistoryKey, readAiHistory, writeAiHistory } from "../../../utils/aiChatHistoryStorage";
import { aiChats, fromServerMessages, newChatId, toServerMessages } from "./aiChatSync";
import { aiService, aiErrorMessage } from "../../../services/aiService";
import { useWorkspace } from "../../../contexts/WorkspaceContext";
import { useAIContext } from "../../../contexts/AIContext";
import { useToast } from "../../../contexts/ToastContext";
import { Rnd } from "react-rnd";
import { useIsMobile } from "../../../hooks/useIsMobile";
import AIMarkdown from "../AIMarkdown";
import AIUsageLine from "../../../features/plan/AIUsageLine";
import { useAIUsage } from "../../../features/plan/usePlan";
import { aiRemaining } from "../../../features/plan/planLimit";
import { useContacts } from "../../../contexts/ContactsContext";
import { withTranscripts } from "../../../utils/aiMentions";
import { useAIMentions } from "./useAIMentions";
import { AIMentionMenu, MentionText, PersonChip } from "./AIMentionMenu";
import {
  Send, X, Plus, History, Info, Copy, Edit2, CornerUpLeft, Sparkles, List,
  MessageSquare, CheckSquare, Zap, Monitor, ChevronRight, ListChecks, Languages, ArrowDownToLine, Check, Square, Trash2,
} from "lucide-react";

const WELCOME = (name = "Oruinwan AI") => ({ id: 1, sender: "ai", text: `Hi, I'm ${name}. Ask me anything about your workspace, or use a quick action below.`, time: now() });

const ASSISTANT_KEY = (ws) => `oruinwan.ai.assistant.${ws}`;
function now() {
  return new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

const ACTION_LABELS = {
  get_current_workspace: 'looked up workspace', get_user_channels: 'listed channels', get_workspace_members: 'listed members',
  send_message_to_channel: 'sent channel message', send_direct_message: 'sent direct message', create_task: 'created task',
  list_my_tasks: 'listed tasks', update_task_status: 'updated task', create_note: 'created note', make_task_from_note: 'made task', make_task_from_file: 'made task', list_recent_notes: 'listed notes',
  search_workspace: 'searched workspace', schedule_meeting: 'scheduled meeting',
  search_messages_with_person: 'searched your messages',
  create_thread: 'started thread', reply_in_thread: 'replied in thread', append_to_note: 'updated note', set_reminder: 'set reminder',
  remember_about_user: 'saved to memory', forget_about_user: 'removed from memory',
};

// Shown while a tool is running during a streamed answer.
const TOOL_PROGRESS = {
  get_current_workspace: 'Checking your workspace', get_user_channels: 'Looking up channels', get_workspace_members: 'Looking up members',
  send_message_to_channel: 'Sending the message', send_direct_message: 'Sending the message', create_task: 'Creating the task',
  list_my_tasks: 'Reading your tasks', update_task_status: 'Updating the task', create_note: 'Creating the note', make_task_from_note: 'Making the task', make_task_from_file: 'Making the task', list_recent_notes: 'Reading your notes',
  search_workspace: 'Searching the workspace', schedule_meeting: 'Scheduling the meeting',
  search_messages_with_person: 'Searching your messages',
  create_thread: 'Starting the thread', reply_in_thread: 'Replying in the thread', append_to_note: 'Updating the note', set_reminder: 'Setting the reminder',
  remember_about_user: 'Saving to memory', forget_about_user: 'Updating memory',
};

const OruinwanAIChat = ({ onClose, isSidebar = false, initialPrompt = null, onPromptConsumed }) => {
  // On a phone the floating window would open off-screen: it fills the screen instead.
  const phone = useIsMobile();
  const { activeWorkspace } = useWorkspace();
  const aiCtx = useAIContext();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const workspaceId = activeWorkspace?.id || activeWorkspace?._id || null;
  // Free plan: AI requests left today (hidden for company plans).
  const aiUsage = useAIUsage(workspaceId);
  const aiOut = aiRemaining(aiUsage) === 0;

  const [messages, setMessages] = useState([WELCOME()]);
  const { user } = useAuth() || {};
  const historyKey = aiHistoryKey(user?._id || user?.id || null);
  // History is stored with the key it belongs to so a user switch never
  // writes one user's history under another user's key.
  const [historyState, setHistoryState] = useState(() => ({ key: historyKey, items: readAiHistory(historyKey) }));
  const chatHistory = historyState.key === historyKey ? historyState.items : [];
  const setChatHistory = useCallback((updater) => {
    setHistoryState(prev => {
      const base = prev.key === historyKey ? prev.items : [];
      const items = typeof updater === 'function' ? updater(base) : updater;
      return { key: historyKey, items };
    });
  }, [historyKey]);
  const [input, setInput] = useState("");
  const [isTyping, setIsTyping] = useState(false);

  // Which assistant answers here: Oruinwan AI, or a model the workspace connected (Claude, ChatGPT…).
  const [assistants, setAssistants] = useState([]);
  const [assistant, setAssistant] = useState(() => {
    try { return localStorage.getItem(ASSISTANT_KEY(workspaceId)) || 'default'; } catch { return 'default'; }
  });
  useEffect(() => {
    if (!workspaceId) return undefined;
    let live = true;
    aiService.assistants(workspaceId).then((list) => {
      if (!live) return;
      setAssistants(list);
      setAssistant((cur) => (list.some((a) => a.id === cur) ? cur : 'default'));
    }).catch(() => live && setAssistants([]));
    return () => { live = false; };
  }, [workspaceId]);
  const current = assistants.find((a) => a.id === assistant) || { id: 'default', name: 'Oruinwan AI' };
  const chooseAssistant = (id) => {
    setAssistant(id);
    try { localStorage.setItem(ASSISTANT_KEY(workspaceId), id); } catch { /* not remembered */ }
    const name = (assistants.find((a) => a.id === id) || {}).name || 'Oruinwan AI';
    setMessages((m) => (m.length === 1 && m[0].id === 1 ? [WELCOME(name)] : m));
  };
  const [showHistory, setShowHistory] = useState(false);
  const [showInfoModal, setShowInfoModal] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [chatTitle, setChatTitle] = useState("Oruinwan AI");
  const [replyingTo, setReplyingTo] = useState(null);
  const [visible, setVisible] = useState(false);
  const [copiedId, setCopiedId] = useState(null);
  const [streamingId, setStreamingId] = useState(null);
  const abortRef = useRef(null);
  const busy = isTyping || streamingId !== null;

  // History saved to the account: one id per conversation. A title the person typed wins;
  // otherwise the server names it after the first question.
  const [chatId, setChatId] = useState(newChatId);
  const customTitle = useRef('');
  const savedRemote = useRef(new Set());
  const savedCount = useRef({});
  useEffect(() => {
    if (busy || !workspaceId) return;
    const msgs = toServerMessages(messages);
    if (!msgs.some((m) => m.role === 'user')) return;
    const id = chatId;
    // Opening a saved conversation changes nothing: don't re-save it (it would jump to the top).
    if (savedCount.current[id] === msgs.length) return;
    aiChats.save(workspaceId, id, { title: customTitle.current, assistant, messages: msgs })
      .then(() => { savedRemote.current.add(id); savedCount.current[id] = msgs.length; })
      .catch(() => { /* offline or older server: the local copy below keeps it */ });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy, messages.length, workspaceId]);

  // Stop any in-flight answer when the panel closes.
  useEffect(() => () => abortRef.current?.abort(), []);

  const endRef = useRef(null);
  const textRef = useRef(null);

  // @mentions of workspace members: the assistant gets who they are (to message them or
  // search our conversation with them), not just the text.
  const { members = [], dms = [] } = useContacts() || {};
  const meId = user?._id || user?.id || null;
  const mention = useAIMentions({ value: input, setValue: setInput, members, me: meId, textRef });

  useEffect(() => {
    if (historyState.key !== historyKey) {
      setHistoryState({ key: historyKey, items: readAiHistory(historyKey) });
    }
  }, [historyKey, historyState.key]);

  useEffect(() => { writeAiHistory(historyState.key, historyState.items); }, [historyState]);
  useEffect(() => { setTimeout(() => setVisible(true), 10); }, []);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages, isTyping]);
  useEffect(() => {
    if (textRef.current) {
      textRef.current.style.height = "auto";
      textRef.current.style.height = Math.min(textRef.current.scrollHeight, 120) + "px";
    }
  }, [input]);

  const conversation = aiCtx?.conversation || null;
  const note = aiCtx?.note || null;
  const task = aiCtx?.task || null;
  const baseLabel = conversation
    ? (conversation.type === 'dm' ? `DM ${conversation.name || ''}`.trim() : `#${String(conversation.name || 'conversation').replace(/^#+/, '')}`)
    : null;
  const contextLabel = conversation
    ? (aiCtx?.thread ? `Thread in ${baseLabel}` : baseLabel)
    : note ? `Note: ${note.title || 'Untitled'}` : task ? `Task: ${task.title}` : null;

  const pushAI = (payload) => setMessages(p => [...p, { id: Date.now() + Math.random(), sender: "ai", time: now(), ...payload }]);
  const pushUser = (text, people = []) => {
    const userMsg = { id: Date.now(), sender: "user", text, replyTo: replyingTo, time: now(), ...(people.length ? { mentions: people } : {}) };
    setMessages(p => [...p, userMsg]);
    if (messages.length === 1) setChatTitle(text.slice(0, 28) + (text.length > 28 ? "…" : ""));
    setReplyingTo(null);
    return userMsg;
  };

  // A question handed over from elsewhere (the composer's /ai command) is asked once.
  const handleSendRef = useRef(null);
  useEffect(() => {
    if (!initialPrompt) return;
    onPromptConsumed?.();
    handleSendRef.current?.(initialPrompt);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialPrompt]);

  const patchMsg = (id, patch) => setMessages(p => p.map(m => (m.id === id ? { ...m, ...(typeof patch === 'function' ? patch(m) : patch) } : m)));

  const handleSend = async (text = input) => {
    if (!text.trim() || busy || aiOut) return;
    const people = mention.peopleFor(text);
    const userMsg = pushUser(text, people);
    const next = [...messages, userMsg];
    setInput(""); mention.reset(); setIsTyping(true);
    const history = next.filter(m => !(m.id === 1 && m.sender === "ai") && !m.isError && !m.kind && !m.stopped)
      .map(m => ({ sender: m.sender, text: m.text }));
    const wantsInsert = /\b(draft|write|reply|respond|compose|rephrase|reword|message)\b/i.test(text);

    const aiId = Date.now() + Math.random();
    const controller = new AbortController();
    abortRef.current = controller;
    let started = false;
    const start = () => {
      if (started) return;
      started = true;
      setIsTyping(false);
      setStreamingId(aiId);
      setMessages(p => [...p, { id: aiId, sender: "ai", time: now(), text: "", streaming: true }]);
    };

    try {
      // Mentioned people go as { id, name } plus our DM with them, decrypted here (E2EE: the server stores only the encrypted text).
      const mentions = people.length ? await withTranscripts(people, { workspaceId, dms, me: meId }) : undefined;
      if (controller.signal.aborted) throw new DOMException('Aborted', 'AbortError');
      const data = await aiService.chatStream({
        message: text, history: history.slice(0, -1), workspaceId, context: aiCtx?.snapshot?.(), signal: controller.signal, assistant, mentions,
        onToken: (_t, full) => { start(); patchMsg(aiId, { text: full, status: null }); },
        onTool: ({ name, status }) => {
          start();
          patchMsg(aiId, { status: status === 'running' ? `${TOOL_PROGRESS[name] || name.replace(/_/g, ' ')}…` : null });
        },
      });
      start();
      patchMsg(aiId, {
        text: data.text || '(no reply)', streaming: false, status: null, actions: data.actionsExecuted || null, sources: data.sources || [],
        kind: wantsInsert && !data.actionsExecuted ? 'draft' : undefined,
      });
    } catch (err) {
      if (controller.signal.aborted) {
        if (started) patchMsg(aiId, m => ({ streaming: false, status: null, stopped: true, text: m.text || 'Stopped.' }));
        else setIsTyping(false);
      } else {
        setIsTyping(false);
        const msg = aiErrorMessage(err, "Sorry, I'm having trouble connecting. Please try again.");
        if (started) patchMsg(aiId, { streaming: false, status: null, isError: true, text: msg });
        else pushAI({ text: msg, isError: true });
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setStreamingId(null);
    }
  };

  const stopAnswer = () => abortRef.current?.abort();

  handleSendRef.current = handleSend;


  /* ── Quick actions: real endpoints, not canned prompts ────────────── */
  const runQuick = async (label, fn) => {
    pushUser(label);
    setIsTyping(true);
    try {
      const payload = await fn();
      setIsTyping(false);
      pushAI(payload);
    } catch (err) {
      setIsTyping(false);
      pushAI({ text: aiErrorMessage(err), isError: true });
    }
  };

  const transcript = () => (conversation?.getMessages?.() || []);

  const quickActions = [
    conversation && {
      icon: List, label: "Summarize",
      run: () => runQuick(`Summarize ${contextLabel}`, async () => {
        const msgs = transcript();
        if (!msgs.length) return { text: "There are no readable messages in this conversation yet." };
        const r = await aiService.conversation({ workspaceId, messages: msgs, mode: 'bullets', title: conversation.name });
        return { text: r.text };
      }),
    },
    conversation && {
      icon: ListChecks, label: "Action items",
      run: () => runQuick(`Action items in ${contextLabel}`, async () => {
        const msgs = transcript();
        if (!msgs.length) return { text: "There are no readable messages in this conversation yet." };
        const r = await aiService.conversation({ workspaceId, messages: msgs, mode: 'action_items', title: conversation.name });
        return { text: r.text, kind: 'action_items', items: r.items || [] };
      }),
    },
    conversation && {
      icon: MessageSquare, label: "Draft reply",
      run: () => runQuick(`Draft a reply in ${contextLabel}`, async () => {
        const r = await aiService.draft({ workspaceId, instruction: 'Write the most helpful next reply from me in this conversation.', messages: transcript().slice(-20) });
        return { text: r.draft, kind: 'draft' };
      }),
    },
    !conversation && { icon: MessageSquare, label: "Draft message", run: () => { setInput("Draft a message that "); textRef.current?.focus(); } },
    { icon: CheckSquare, label: "Add task", run: () => { setInput("Create a task: "); textRef.current?.focus(); } },
    { icon: Monitor, label: "What's on screen", run: () => handleSend("Briefly tell me what I'm looking at right now and what you can help with here.") },
  ].filter(Boolean);

  /* ── Result actions (insert draft, create tasks, translate) ───────── */
  const insertDraft = (text) => {
    const ok = aiCtx?.insertIntoComposer?.(text);
    if (ok) showToast('Inserted into the message box', 'success');
    else { navigator.clipboard?.writeText(text); showToast('Copied — open a conversation to insert it', 'info'); }
  };

  const createTasksFromItems = async (msgId, items) => {
    try {
      const text = items.map(i => `${i.title}${i.owner ? ` (owner: ${i.owner})` : ''}${i.due ? ` due ${i.due}` : ''} [${i.priority}]`).join('\n');
      const r = await aiService.extractTasks({ workspaceId, text, create: true, max: items.length });
      setMessages(p => p.map(m => m.id === msgId ? { ...m, created: r.created } : m));
      showToast(`${r.created.length} task${r.created.length === 1 ? '' : 's'} created`, 'success');
    } catch (err) {
      showToast(aiErrorMessage(err, 'Could not create tasks'), 'error');
    }
  };

  const translateReply = async (msgId, text) => {
    const lang = window.prompt('Translate to which language? (e.g. en, es, hi)', 'en');
    if (!lang) return;
    try {
      const r = await aiService.translate({ text, targetLang: lang.trim(), workspaceId });
      setMessages(p => p.map(m => m.id === msgId ? { ...m, translated: r.translated } : m));
    } catch (err) {
      showToast(aiErrorMessage(err, 'Translation failed'), 'error');
    }
  };

  const copyText = async (id, text) => {
    try { await navigator.clipboard.writeText(text); setCopiedId(id); setTimeout(() => setCopiedId(null), 1200); } catch { /* ignore */ }
  };

  // A conversation the server couldn't save stays in this browser's history instead.
  const keepLocally = () => {
    if (messages.length > 1 && !savedRemote.current.has(chatId))
      setChatHistory(p => [{ id: Date.now(), title: chatTitle, messages: [...messages], date: new Date().toLocaleDateString() }, ...p]);
  };

  const startFresh = () => {
    setChatId(newChatId());
    customTitle.current = '';
  };

  const handleNewChat = () => {
    keepLocally();
    setMessages([WELCOME(current.name)]); setChatTitle("Oruinwan AI"); setShowHistory(false); startFresh();
    aiService.clearMemory(workspaceId).catch(() => {});
  };

  // Saved conversations (account) plus any kept only in this browser.
  const [remoteHistory, setRemoteHistory] = useState(null);
  const [renamingId, setRenamingId] = useState(null);
  const [renameText, setRenameText] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  useEffect(() => {
    if (!showHistory || !workspaceId) return undefined;
    let live = true;
    setRemoteHistory(null);
    (async () => {
      // Move conversations saved only in this browser to the account, once.
      for (const item of chatHistory) {
        const msgs = toServerMessages(item.messages);
        if (!msgs.some((m) => m.role === 'user')) continue;
        try {
          await aiChats.save(workspaceId, newChatId(), { title: item.title === 'Oruinwan AI' ? '' : item.title, messages: msgs });
          setChatHistory((p) => p.filter((h) => h.id !== item.id));
        } catch { break; }
      }
      try {
        const list = await aiChats.list(workspaceId);
        if (live) setRemoteHistory(list);
      } catch {
        if (live) setRemoteHistory(false);
      }
    })();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showHistory, workspaceId]);

  const loadChat = async (chat) => {
    keepLocally();
    setShowHistory(false);
    if (!chat.remote) {
      setMessages(chat.messages); setChatTitle(chat.title); startFresh();
      return;
    }
    try {
      const full = await aiChats.get(workspaceId, chat.id);
      setMessages([WELCOME(current.name), ...fromServerMessages(full)]);
      setChatTitle(full.title || 'Oruinwan AI');
      setChatId(full.id);
      savedRemote.current.add(full.id);
      savedCount.current[full.id] = toServerMessages(fromServerMessages(full)).length;
      customTitle.current = '';
    } catch (err) {
      showToast(aiErrorMessage(err, 'Could not open that conversation'), 'error');
    }
  };

  const saveRename = async (id) => {
    const title = renameText.trim();
    setRenamingId(null);
    if (!title) return;
    try {
      await aiChats.rename(workspaceId, id, title);
      setRemoteHistory((list) => (list || []).map((c) => (c.id === id ? { ...c, title } : c)));
      if (id === chatId) { setChatTitle(title); customTitle.current = title; }
    } catch (err) {
      showToast(aiErrorMessage(err, 'Could not rename it'), 'error');
    }
  };

  const deleteRemote = async (id) => {
    try {
      await aiChats.remove(workspaceId, id);
      setRemoteHistory((list) => (list || []).filter((c) => c.id !== id));
      if (id === chatId) { setMessages([WELCOME(current.name)]); setChatTitle('Oruinwan AI'); startFresh(); }
    } catch (err) {
      showToast(aiErrorMessage(err, 'Could not delete it'), 'error');
    }
  };

  const clearAll = async () => {
    setConfirmClear(false);
    setChatHistory([]);
    if (historyKey) localStorage.removeItem(historyKey);
    try {
      await aiChats.clear(workspaceId);
      setRemoteHistory([]);
    } catch (err) {
      showToast(aiErrorMessage(err, 'Could not clear the saved conversations'), 'error');
    }
  };

  const historyItems = [
    ...(remoteHistory || []).map((c) => ({ id: c.id, title: c.title || 'Conversation', date: new Date(c.updatedAt).toLocaleDateString(), remote: true })),
    ...chatHistory,
  ];

  const handleClose = () => {
    if (chatTitle !== "Oruinwan AI" && !chatHistory.find(h => h.title === chatTitle && h.date === new Date().toLocaleDateString())) keepLocally();
    onClose();
  };

  const handleSaveEdit = (id, text) => {
    setMessages(p => p.map(m => m.id === id ? { ...m, text } : m));
    setEditingId(null);
  };

  const iconBtn = { padding: '6px', color: 'var(--text-muted)', background: 'none', border: 'none', borderRadius: 'var(--r-sm)', cursor: 'pointer', display: 'flex', transition: '150ms ease' };
  const smallBtn = { display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '3px 8px', fontSize: '11px', fontWeight: 600, background: 'var(--bg-active)', border: '1px solid var(--border-accent)', borderRadius: 'var(--r-sm)', color: 'var(--text-primary)', cursor: 'pointer', fontFamily: 'var(--font)' };

  const panel = (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', position: 'relative', overflow: 'hidden', background: 'var(--bg-base)', color: 'var(--text-primary)', fontFamily: 'var(--font)', transition: 'opacity 300ms ease, transform 300ms ease', opacity: visible ? 1 : 0, transform: isSidebar ? (visible ? 'translateX(0)' : 'translateX(32px)') : (visible ? 'scale(1)' : 'scale(0.95)') }}
      className={!isSidebar ? 'border border-[var(--border-default)]' : ''}>

      {showInfoModal && (
        <div style={{ position: 'absolute', inset: 0, zIndex: 50, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg-overlay)' }}>
          <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-default)', borderRadius: 'var(--r-sm)', width: '85%', maxWidth: '320px', padding: '20px', position: 'relative' }}>
            <button onClick={() => setShowInfoModal(false)} style={{ position: 'absolute', top: '12px', right: '12px', background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}><X size={16} /></button>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', marginBottom: '16px', textAlign: 'center' }}>
              <div style={{ width: '40px', height: '40px', borderRadius: 'var(--r-sm)', background: 'var(--bg-active)', border: '1px solid var(--border-accent)', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: '10px' }}>
                <Sparkles size={18} style={{ color: 'var(--accent)' }} />
              </div>
              <h3 style={{ fontWeight: 600, color: 'var(--text-primary)', fontSize: '14px', margin: '0 0 4px' }}>About Oruinwan Intelligence</h3>
              <p style={{ fontSize: '11px', color: 'var(--text-muted)', margin: 0 }}>Workspace-aware · provider set in Settings → AI</p>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div>
                <p style={{ fontSize: '10px', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.12em', marginBottom: '8px' }}>What I can do</p>
                <ul style={{ fontSize: '12px', color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: '5px', paddingLeft: 0, listStyle: 'none', margin: 0 }}>
                  {['Summarize the open conversation and pull out action items', 'Draft replies and insert them into the message box', 'Create and update tasks, notes and meetings', 'Send messages on your behalf (only when you ask)', 'Answer questions from your knowledge pages'].map(c => (
                    <li key={c} style={{ display: 'flex', alignItems: 'center', gap: '6px' }}><span style={{ width: '4px', height: '4px', borderRadius: '50%', background: 'var(--accent)', flexShrink: 0, display: 'inline-block' }} />{c}</li>
                  ))}
                </ul>
              </div>
              <div>
                <p style={{ fontSize: '10px', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.12em', marginBottom: '8px' }}>Privacy</p>
                <ul style={{ fontSize: '12px', color: 'var(--text-muted)', display: 'flex', flexDirection: 'column', gap: '5px', paddingLeft: 0, listStyle: 'none', margin: 0 }}>
                  {['Messages are encrypted on the device; only what your device can read is sent to the model', 'May make mistakes — verify important information'].map(c => (
                    <li key={c} style={{ display: 'flex', alignItems: 'center', gap: '6px' }}><span style={{ width: '4px', height: '4px', borderRadius: '50%', background: 'var(--border-accent)', flexShrink: 0, display: 'inline-block' }} />{c}</li>
                  ))}
                </ul>
              </div>
            </div>
            <button onClick={() => setShowInfoModal(false)} style={{ width: '100%', marginTop: '16px', padding: '8px', background: 'var(--bg-active)', border: '1px solid var(--border-accent)', borderRadius: 'var(--r-sm)', color: 'var(--text-primary)', fontSize: '13px', fontWeight: 600, cursor: 'pointer', fontFamily: 'var(--font)' }}>Got it</button>
          </div>
        </div>
      )}

      {showHistory && (
        <div style={{ position: 'absolute', inset: 0, zIndex: 20, display: 'flex' }}>
          <div style={{ width: '220px', background: 'var(--bg-surface)', borderRight: '1px solid var(--border-default)', display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', borderBottom: '1px solid var(--border-subtle)' }}>
              <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>History</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                {historyItems.length > 0 && (confirmClear ? (
                  <span style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 10 }}>
                    <button onClick={clearAll} data-testid="ai-history-clear-confirm" style={{ fontSize: '10px', color: 'var(--state-danger)', background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'var(--font)', fontWeight: 600 }}>Clear all</button>
                    <button onClick={() => setConfirmClear(false)} style={{ fontSize: '10px', color: 'var(--text-muted)', background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'var(--font)' }}>Cancel</button>
                  </span>
                ) : (
                  <button onClick={() => setConfirmClear(true)} data-testid="ai-history-clear"
                    style={{ fontSize: '10px', color: 'var(--state-danger)', background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'var(--font)' }}>Clear</button>
                ))}
                <button onClick={() => setShowHistory(false)} aria-label="Close history" style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', display: 'flex' }}><X size={14} /></button>
              </div>
            </div>
            <div style={{ flex: 1, overflowY: 'auto', padding: '6px' }} data-testid="ai-history-list">
              {remoteHistory === null && chatHistory.length === 0 ? (
                <div style={{ padding: '32px 12px', textAlign: 'center', fontSize: '12px', color: 'var(--text-muted)' }}>Loading…</div>
              ) : historyItems.length === 0 ? (
                <div style={{ padding: '32px 12px', textAlign: 'center', fontSize: '12px', color: 'var(--text-muted)' }}>No history yet. Conversations are saved to your account.</div>
              ) : historyItems.map(chat => (
                <div key={chat.id} style={{ display: 'flex', alignItems: 'center', gap: 2, borderRadius: 'var(--r-sm)', background: chat.id === chatId ? 'var(--bg-active)' : 'none' }}>
                  {renamingId === chat.id ? (
                    <input
                      autoFocus
                      value={renameText}
                      maxLength={120}
                      aria-label="Conversation name"
                      onChange={(e) => setRenameText(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') saveRename(chat.id); if (e.key === 'Escape') setRenamingId(null); }}
                      onBlur={() => saveRename(chat.id)}
                      style={{ flex: 1, minWidth: 0, margin: '4px 6px', padding: '4px 6px', fontSize: 12, fontFamily: 'var(--font)', color: 'var(--text-primary)', background: 'var(--bg-base)', border: '1px solid var(--border-accent)', borderRadius: 'var(--r-sm)' }}
                    />
                  ) : (
                    <button onClick={() => loadChat(chat)}
                      style={{ flex: 1, minWidth: 0, textAlign: 'left', padding: '8px 10px', fontSize: '12px', color: 'var(--text-secondary)', background: 'none', border: 'none', borderRadius: 'var(--r-sm)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px', fontFamily: 'var(--font)' }}>
                      <MessageSquare size={12} style={{ flexShrink: 0, color: 'var(--text-muted)' }} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 500 }}>{chat.title}</div>
                        <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '2px' }}>{chat.date}{chat.remote ? '' : ' · this browser'}</div>
                      </div>
                      <ChevronRight size={11} style={{ flexShrink: 0, color: 'var(--text-muted)' }} />
                    </button>
                  )}
                  {chat.remote && renamingId !== chat.id && (
                    <>
                      <button title="Rename" aria-label={`Rename ${chat.title}`} onClick={() => { setRenamingId(chat.id); setRenameText(chat.title); }}
                        style={{ padding: 4, background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', display: 'flex' }}><Edit2 size={11} /></button>
                      <button title="Delete" aria-label={`Delete ${chat.title}`} onClick={() => deleteRemote(chat.id)}
                        style={{ padding: 4, background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', display: 'flex' }}><Trash2 size={11} /></button>
                    </>
                  )}
                </div>
              ))}
            </div>
          </div>
          <div style={{ flex: 1, background: 'var(--bg-overlay)' }} onClick={() => setShowHistory(false)} />
        </div>
      )}

      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 14px', height: '48px', borderBottom: '1px solid var(--border-subtle)', flexShrink: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
          <div style={{ width: '28px', height: '28px', borderRadius: 'var(--r-sm)', background: 'var(--bg-active)', border: '1px solid var(--border-accent)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <Sparkles size={14} style={{ color: 'var(--accent)' }} />
          </div>
          <div style={{ minWidth: 0 }}>
            {assistants.length > 1 ? (
              <select
                value={assistant}
                onChange={(e) => chooseAssistant(e.target.value)}
                aria-label="Assistant"
                title="Who answers: Oruinwan AI or a connected model"
                data-testid="assistant-picker"
                style={{ height: 24, maxWidth: 180, padding: '0 4px', fontSize: 13, fontWeight: 600, fontFamily: 'var(--font)', color: 'var(--text-primary)', background: 'var(--bg-surface)', border: '1px solid var(--border-default)', borderRadius: 'var(--r-sm)', cursor: 'pointer' }}
              >
                {assistants.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            ) : (
              <h3 style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)', lineHeight: 1.2, margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{chatTitle}</h3>
            )}
            <span style={{ fontSize: '10px', color: contextLabel ? 'var(--accent)' : 'var(--text-muted)', display: 'block', marginTop: '1px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {contextLabel ? `Context: ${contextLabel}` : assistants.length > 1 ? `${current.name}${current.model ? ` · ${current.model}` : ''}` : 'Oruinwan Intelligence · ⌘⇧A'}
            </span>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
          {[
            { icon: Info, title: 'About', fn: () => setShowInfoModal(true) },
            { icon: History, title: 'History', fn: () => setShowHistory(v => !v) },
            { icon: Plus, title: 'New chat', fn: handleNewChat },
            { icon: X, title: 'Close', fn: handleClose },
          ].map(({ icon: Icon, title, fn }) => (
            <button key={title} onClick={fn} title={title} style={iconBtn}
              onMouseEnter={e => { e.currentTarget.style.background = 'var(--bg-hover)'; e.currentTarget.style.color = 'var(--text-primary)'; }}
              onMouseLeave={e => { e.currentTarget.style.background = 'none'; e.currentTarget.style.color = 'var(--text-muted)'; }}>
              <Icon size={15} />
            </button>
          ))}
        </div>
      </div>

      {/* Messages */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '14px', display: 'flex', flexDirection: 'column', gap: '10px' }} className="custom-scrollbar">
        {messages.length === 1 && (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100%', textAlign: 'center', padding: '32px 16px', userSelect: 'none' }}>
            <div style={{ width: '52px', height: '52px', borderRadius: 'var(--r-sm)', background: 'var(--bg-active)', border: '1px solid var(--border-accent)', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: '14px' }}>
              <Sparkles size={22} style={{ color: 'var(--accent)' }} />
            </div>
            <h4 style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-primary)', margin: '0 0 6px' }}>Oruinwan Intelligence</h4>
            <p style={{ fontSize: '12px', color: 'var(--text-secondary)', maxWidth: '220px', lineHeight: 1.6, margin: '0 0 14px' }}>
              {contextLabel ? `I can see ${contextLabel}. Ask about it, summarize it, or draft a reply.` : 'Open a conversation, note or task and I can work on it — or just ask.'}
            </p>
            <div style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '11px', color: 'var(--text-muted)' }}>
              <Zap size={10} style={{ color: 'var(--accent)' }} /> Workspace-aware assistant
            </div>
          </div>
        )}

        {messages.map((msg, i) => (
          <div key={msg.id || i} className={`flex ${msg.sender === "ai" ? "justify-start" : "justify-end"} group`}>
            <div className={`flex flex-col max-w-[92%] ${msg.sender === "user" ? "items-end" : "items-start"}`}>
              {msg.replyTo && (
                <div style={{ marginBottom: '4px', padding: '4px 10px', fontSize: '11px', borderLeft: '2px solid var(--accent)', background: 'var(--bg-active)', color: 'var(--text-muted)', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {msg.replyTo.text.slice(0, 60)}…
                </div>
              )}

              {editingId === msg.id ? (
                <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-default)', borderRadius: 'var(--r-sm)', padding: '10px', minWidth: '180px' }}>
                  <textarea style={{ width: '100%', background: 'transparent', fontSize: '13px', color: 'var(--text-primary)', border: 'none', outline: 'none', resize: 'none', fontFamily: 'var(--font)' }}
                    defaultValue={msg.text} autoFocus rows={Math.max(2, Math.ceil(msg.text.length / 35))}
                    onKeyDown={e => {
                      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSaveEdit(msg.id, e.target.value); handleSend(e.target.value); }
                      if (e.key === 'Escape') setEditingId(null);
                    }} />
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '6px' }}>
                    <button onClick={() => setEditingId(null)} style={{ fontSize: '11px', color: 'var(--text-muted)', background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'var(--font)' }}>Cancel</button>
                  </div>
                </div>
              ) : (
                <div style={{ padding: '10px 12px', fontSize: '13px', lineHeight: 1.6, borderRadius: 'var(--r-sm)', whiteSpace: msg.sender === 'ai' && !msg.isError ? 'normal' : 'pre-wrap', wordBreak: 'break-word',
                  background: msg.sender === 'ai' ? 'var(--bg-surface)' : 'var(--bg-active)', color: 'var(--text-primary)',
                  border: `1px solid ${msg.isError ? 'var(--state-danger)' : msg.sender === 'ai' ? 'var(--border-default)' : 'var(--border-accent)'}` }}>
                  {msg.sender === 'ai' && !msg.isError
                    ? <AIMarkdown text={msg.text} streaming={msg.streaming} />
                    : msg.mentions?.length ? <MentionText text={msg.text} people={msg.mentions} /> : msg.text}
                  {msg.status && (
                    <span style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: msg.text ? '6px' : 0, fontSize: '11px', color: 'var(--text-secondary)' }}>
                      <span className="ai-status-dot" /> {msg.status}
                    </span>
                  )}
                  {msg.stopped && <span style={{ display: 'block', marginTop: '6px', fontSize: '10px', color: 'var(--text-muted)' }}>Stopped</span>}
                  {msg.translated && (
                    <div style={{ marginTop: '8px', paddingTop: '8px', borderTop: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }}>
                      <span style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'block', marginBottom: '2px' }}>Translation</span>{msg.translated}
                    </div>
                  )}
                </div>
              )}

              {editingId !== msg.id && (
                <div className={`flex items-center gap-2 mt-1 ${msg.sender === "user" ? "flex-row-reverse" : ""}`}>
                  <span style={{ fontSize: '9px', color: 'var(--text-muted)', padding: '0 4px' }}>{msg.time}</span>
                  <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                    <button onClick={() => setReplyingTo(msg)} style={{ ...iconBtn, padding: '3px' }} title="Reply"><CornerUpLeft size={11} /></button>
                    <button onClick={() => copyText(msg.id, msg.text)} style={{ ...iconBtn, padding: '3px' }} title="Copy">{copiedId === msg.id ? <Check size={11} /> : <Copy size={11} />}</button>
                    {msg.sender === "user" && <button onClick={() => setEditingId(msg.id)} style={{ ...iconBtn, padding: '3px' }} title="Edit"><Edit2 size={11} /></button>}
                    {msg.sender === "ai" && !msg.isError && <button onClick={() => translateReply(msg.id, msg.text)} style={{ ...iconBtn, padding: '3px' }} title="Translate"><Languages size={11} /></button>}
                  </div>
                </div>
              )}

              {/* Result actions */}
              {msg.sender === 'ai' && !msg.isError && msg.kind === 'draft' && (
                <div style={{ display: 'flex', gap: '6px', marginTop: '4px' }}>
                  <button onClick={() => insertDraft(msg.text)} style={smallBtn}><ArrowDownToLine size={11} /> Insert into message box</button>
                </div>
              )}
              {msg.kind === 'action_items' && msg.items?.length > 0 && (
                <div style={{ display: 'flex', gap: '6px', marginTop: '4px', alignItems: 'center' }}>
                  {msg.created ? (
                    <span style={{ fontSize: '11px', color: 'var(--state-success)' }}>✓ {msg.created.length} task{msg.created.length === 1 ? '' : 's'} created</span>
                  ) : (
                    <button onClick={() => createTasksFromItems(msg.id, msg.items)} style={smallBtn}><CheckSquare size={11} /> Create {msg.items.length} task{msg.items.length === 1 ? '' : 's'}</button>
                  )}
                  {msg.created?.length > 0 && workspaceId && (
                    <button onClick={() => navigate(`/workspace/${workspaceId}/tasks`)} style={{ ...smallBtn, background: 'none', border: '1px solid var(--border-default)', color: 'var(--text-secondary)' }}>Open tasks</button>
                  )}
                </div>
              )}
              {msg.sources?.length > 0 && !msg.isError && (
                <div className="flex flex-wrap items-center gap-1 mt-1.5" aria-label="Sources">
                  <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>Sources:</span>
                  {msg.sources.map((src) => {
                    const to = !workspaceId ? null
                      : src.type === 'note' ? `/workspace/${workspaceId}/notes/${src.id}`
                        : src.type === 'task' ? `/workspace/${workspaceId}/tasks` : null;
                    const label = `${src.type === 'task' ? 'Task' : src.type === 'note' ? 'Note' : 'Page'}: ${src.title}`;
                    return to ? (
                      <button key={`${src.type}-${src.id}`} onClick={() => navigate(to)} title={`Open ${label}`}
                        style={{ fontSize: '10px', padding: '2px 8px', borderRadius: '99px', border: '1px solid var(--border-default)', background: 'var(--bg-active)', color: 'var(--text-secondary)', cursor: 'pointer', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {label}
                      </button>
                    ) : (
                      <span key={`${src.type}-${src.id}`} style={{ fontSize: '10px', padding: '2px 8px', borderRadius: '99px', border: '1px solid var(--border-default)', color: 'var(--text-secondary)' }}>{label}</span>
                    );
                  })}
                </div>
              )}
              {msg.actions?.length > 0 && (
                <div className="flex flex-wrap gap-1 mt-1.5">
                  {msg.actions.map((act, j) => {
                    const ok = act.result?.success !== false;
                    return (
                      <span key={j} title={act.result?.error || JSON.stringify(act.parameters || {})}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '10px', padding: '2px 8px', borderRadius: '99px', border: `1px solid ${ok ? 'rgba(90,186,138,0.35)' : 'rgba(224,82,82,0.4)'}`, color: ok ? 'var(--state-success)' : 'var(--state-danger)', background: ok ? 'rgba(90,186,138,0.08)' : 'rgba(224,82,82,0.08)' }}>
                        {ok ? '✓' : '✕'} {act.function === 'send_direct_message' && ok && act.result?.to ? `sent to ${act.result.to}` : (ACTION_LABELS[act.function] || act.function.replace(/_/g, ' '))}
                      </span>
                    );
                  })}
                </div>
              )}
              {/* What the assistant sent on my behalf, word for word, with a way to the conversation. */}
              {msg.actions?.filter((act) => act.function === 'send_direct_message' && act.result?.success !== false && act.result?.sent).map((act, j) => (
                <div key={`sent-${j}`} data-testid="ai-sent-message"
                  style={{ marginTop: '6px', padding: '8px 10px', borderLeft: '2px solid var(--accent)', background: 'var(--bg-active)', borderRadius: '0 2px 2px 0', maxWidth: '100%' }}>
                  <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginBottom: '3px', display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap' }}>
                    Sent as you to {act.result.toUserId
                      ? <PersonChip person={{ id: act.result.toUserId, username: act.result.username || act.result.to, name: act.result.to }}>{act.result.to}</PersonChip>
                      : act.result.to}
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--text-primary)', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{act.result.sent}</div>
                  {act.result.dmSessionId && workspaceId && (
                    <button onClick={() => navigate(`/workspace/${workspaceId}/messages/dm/${act.result.dmSessionId}`)} style={{ ...smallBtn, marginTop: '6px' }}>
                      <MessageSquare size={11} /> Open conversation
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        ))}

        {isTyping && (
          <div style={{ display: 'flex', justifyContent: 'flex-start' }}>
            <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-default)', borderRadius: 'var(--r-sm)', padding: '10px 14px', display: 'flex', alignItems: 'center', gap: '5px' }}>
              {[0, 1, 2].map(k => (
                <span key={k} style={{ width: '6px', height: '6px', borderRadius: '50%', background: 'var(--accent)', opacity: 0.7, animation: 'bounce 1s infinite', animationDelay: `${k * 120}ms`, display: 'inline-block' }} />
              ))}
            </div>
          </div>
        )}
        <div ref={endRef} />
      </div>

      {/* Quick actions */}
      {messages.length < 3 && (
        <div style={{ padding: '0 10px 8px', display: 'flex', gap: '6px', overflowX: 'auto', flexShrink: 0 }} className="no-scrollbar">
          {quickActions.map(({ icon: Icon, label, run }) => (
            <button key={label} onClick={run}
              style={{ display: 'flex', alignItems: 'center', gap: '5px', padding: '5px 10px', background: 'var(--bg-surface)', border: '1px solid var(--border-default)', borderRadius: 'var(--r-sm)', fontSize: '11px', color: 'var(--text-secondary)', cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: 0, fontFamily: 'var(--font)', transition: '150ms ease' }}
              onMouseEnter={e => { e.currentTarget.style.background = 'var(--bg-hover)'; e.currentTarget.style.borderColor = 'var(--border-accent)'; e.currentTarget.style.color = 'var(--text-primary)'; }}
              onMouseLeave={e => { e.currentTarget.style.background = 'var(--bg-surface)'; e.currentTarget.style.borderColor = 'var(--border-default)'; e.currentTarget.style.color = 'var(--text-secondary)'; }}>
              <Icon size={11} style={{ color: 'var(--accent)', flexShrink: 0 }} />
              {label}
            </button>
          ))}
        </div>
      )}

      {/* Composer */}
      <div style={{ padding: '8px 12px 12px', flexShrink: 0, background: 'var(--bg-surface)', borderTop: '1px solid var(--border-subtle)' }}>
        {replyingTo && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'var(--bg-active)', borderLeft: '2px solid var(--accent)', padding: '6px 10px', marginBottom: '8px', borderRadius: '0 2px 2px 0' }}>
            <div style={{ overflow: 'hidden' }}>
              <span style={{ fontSize: '10px', fontWeight: 700, color: 'var(--accent)', display: 'block' }}>{replyingTo.sender === 'user' ? 'You' : 'Oruinwan AI'}</span>
              <span style={{ fontSize: '11px', color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'block' }}>{replyingTo.text.slice(0, 60)}</span>
            </div>
            <button onClick={() => setReplyingTo(null)} style={{ color: 'var(--text-muted)', background: 'none', border: 'none', cursor: 'pointer', marginLeft: '8px', display: 'flex' }}><X size={12} /></button>
          </div>
        )}
        <AIMentionMenu {...mention.menu} />
        {mention.active.length > 0 && (
          <div data-testid="ai-mentioned-people" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px', marginBottom: '6px', fontSize: '11px', color: 'var(--text-muted)' }}>
            <span>Mentioning</span>
            {mention.active.map((p) => <PersonChip key={p.id} person={p}>{p.name || `@${p.username}`}</PersonChip>)}
          </div>
        )}
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: '8px', background: 'var(--bg-input)', border: '1px solid var(--border-default)', borderRadius: 'var(--r-sm)', padding: '8px 10px', transition: '150ms ease' }}
          onFocusCapture={e => e.currentTarget.style.borderColor = 'var(--border-accent)'}
          onBlurCapture={e => e.currentTarget.style.borderColor = 'var(--border-default)'}>
          <textarea ref={textRef} rows={1} value={input} onChange={mention.onChange} onSelect={mention.onSelect}
            placeholder={contextLabel ? `Ask ${current.name} about ${contextLabel}…` : `Message ${current.name}… (@ to mention someone)`}
            aria-label={`Message ${current.name}`}
            style={{ flex: 1, background: 'transparent', border: 'none', outline: 'none', fontSize: '13px', color: 'var(--text-primary)', resize: 'none', padding: '1px 0', maxHeight: '112px', fontFamily: 'var(--font)' }}
            onKeyDown={e => { if (mention.onKeyDown(e)) return; if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (!busy) handleSend(); } }} />
          {streamingId !== null || (isTyping && abortRef.current) ? (
            <button onClick={stopAnswer} aria-label="Stop generating" title="Stop generating"
              style={{ padding: '5px', background: 'var(--accent-dim)', border: '1px solid var(--accent)', borderRadius: 'var(--r-sm)', color: 'var(--accent)', cursor: 'pointer', display: 'flex' }}>
              <Square size={14} fill="currentColor" />
            </button>
          ) : (
            <button onClick={() => handleSend()} disabled={!input.trim() || aiOut} aria-label="Send" title={aiOut ? "No AI requests left today on the free plan" : undefined}
              style={{ padding: '5px', background: input.trim() ? 'var(--accent-dim)' : 'none', border: `1px solid ${input.trim() ? 'var(--accent)' : 'transparent'}`, borderRadius: 'var(--r-sm)', color: input.trim() ? 'var(--accent)' : 'var(--text-muted)', cursor: input.trim() ? 'pointer' : 'not-allowed', display: 'flex', transition: '150ms ease' }}>
              <Send size={14} />
            </button>
          )}
        </div>
        <AIUsageLine usage={aiUsage} />
        <p style={{ textAlign: 'center', fontSize: '10px', color: 'var(--text-muted)', marginTop: '6px' }}>AI can make mistakes. Check important info.</p>
      </div>
    </div>
  );

  if (isSidebar) return panel;

  if (phone) {
    return (
      <div className="z-50" role="dialog" aria-label="Oruinwan AI"
        style={{ position: 'fixed', inset: 0, paddingTop: 'env(safe-area-inset-top, 0px)', paddingBottom: 'env(safe-area-inset-bottom, 0px)', background: 'var(--bg-base)' }}>
        {panel}
      </div>
    );
  }

  const width = Math.min(380, window.innerWidth - 32);
  const height = Math.min(620, window.innerHeight - 96);
  return (
    <Rnd default={{ x: Math.max(16, window.innerWidth - width - 40), y: 80, width, height: Math.max(400, height) }} minWidth={320} minHeight={400} bounds="window" className="z-50" enableResizing dragHandleClassName="cursor-move">
      {panel}
    </Rnd>
  );
};

export default OruinwanAIChat;
