import React, { useRef, useEffect, useMemo, useState, useCallback } from 'react';
import MessageEvent from './MessageEvent';
import PollEvent from './PollEvent';
import SystemEvent from './SystemEvent';
import SystemEventItem from '../SystemEventItem';
import MeetingEvent from './MeetingEvent';
import IntegrationEvent from '../../integrations/IntegrationEvent';
import JoinMarker from '../chatWindowComp/messages/JoinMarker';
import { Lock, Hash } from 'lucide-react';
import logger from '../../../utils/logger';
import { useToast } from '../../../contexts/ToastContext';
import { useDateFormatter } from '../../../hooks/useUserPreferences';
import { motionClass, useArrivals, useReducedMotion } from '../../../utils/motion';

function ConversationStream({
    events = [],
    systemEvents = [],
    creatorName = null,
    channelCreatedAt = null,
    channelName = null,
    channelCreatedById = null,
    isPrivate = false,
    loading = false,
    onLoadMore,
    hasMore = false,
    onLoadNewer,
    hasMoreNewer = false,
    onJumpToDate,
    actions = {},
    conversationType = 'channel',
    channelMembers = [],
    userJoinedAt = null,
    onThreadOpen,
    onReply,
    replyingTo = null,
    onCancelReply,
    currentUserId,
    threadCounts = {},
    conversationId = null,
    showThreadsOnly = false,
    searchQuery = '',
}) {
        const streamRef = useRef(null);
    const bottomRef = useRef(null);
    // Scroll only the message list. scrollIntoView would also scroll every ancestor (even
    // overflow:hidden ones), pushing the channel header off screen.
    const scrollToEnd = useCallback((behavior) => {
        const el = streamRef.current;
        if (el) el.scrollTo({ top: el.scrollHeight, behavior });
    }, []);
    const lastBlurTimeRef = useRef(0);
    const isJumpingRef = useRef(false);
    const prevScrollHeight = useRef(0);
    const prevEventsLengthRef = useRef(0); 
    const [openMsgMenuId, setOpenMsgMenuId] = useState(null);
    const [jumpedMsgId, setJumpedMsgId] = useState(null);

    const { showToast } = useToast();

    const toggleMsgMenu = (e, id) => {
        if (e && e.stopPropagation) e.stopPropagation();
        setOpenMsgMenuId(prev => prev === id ? null : id);
    };

    
    useEffect(() => {
        const handleClickOutside = () => setOpenMsgMenuId(null);
        if (openMsgMenuId) {
            document.addEventListener('click', handleClickOutside);
        }
        return () => {
            document.removeEventListener('click', handleClickOutside);
        };
    }, [openMsgMenuId]);

    
    useEffect(() => {
        prevEventsLengthRef.current = 0;
        
        if (bottomRef.current) {
            requestAnimationFrame(() => {
                scrollToEnd('instant');
            });
        }
    }, [conversationId, scrollToEnd]);

    
    useEffect(() => {
        if (!bottomRef.current) return;

        const currentLen = events.length;
        const isInitialLoad = prevEventsLengthRef.current === 0 && currentLen > 0;
        const isNewMessage = currentLen > prevEventsLengthRef.current;

        if (isInitialLoad) {
            if (isJumpingRef.current) {
                isJumpingRef.current = false;
                prevEventsLengthRef.current = currentLen;
                return;
            }
            requestAnimationFrame(() => {
                requestAnimationFrame(() => {
                    scrollToEnd('instant');
                });
            });
        } else if (isNewMessage) {
            
            const el = streamRef.current;
            const isNearBottom = el
                ? el.scrollHeight - el.scrollTop - el.clientHeight < 200
                : true;
            if (isNearBottom) {
                scrollToEnd('smooth');
            }
        }

        prevEventsLengthRef.current = currentLen;
    }, [events, scrollToEnd]);

    
    useEffect(() => {
        if (streamRef.current && loading && hasMore) {
            prevScrollHeight.current = streamRef.current.scrollHeight;
        }
    }, [loading, hasMore]);

    useEffect(() => {
        if (streamRef.current && !loading && prevScrollHeight.current > 0) {
            const newScrollHeight = streamRef.current.scrollHeight;
            const scrollDiff = newScrollHeight - prevScrollHeight.current;
            streamRef.current.scrollTop = scrollDiff;
            prevScrollHeight.current = 0;
        }
    }, [loading]);

    
    const minDateString = useMemo(() => {
        const channelCreated = channelCreatedAt ? new Date(channelCreatedAt) : new Date();
        // The whole history is readable, so "jump to date" starts when the channel began.
        const start = channelCreated;
        const year = start.getFullYear();
        const month = String(start.getMonth() + 1).padStart(2, '0');
        const day = String(start.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    }, [channelCreatedAt]);

    const maxDateString = useMemo(() => {
        const today = new Date();
        const year = today.getFullYear();
        const month = String(today.getMonth() + 1).padStart(2, '0');
        const day = String(today.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    }, []);

    const handleDateChange = async (e) => {
        const inputEl = e.target;
        inputEl.blur();

        const selectedDateStr = inputEl.value;
        if (!selectedDateStr) return;

        inputEl.value = '';

        const dayStart = new Date(`${selectedDateStr}T00:00:00`).toISOString();
        const dayEnd = new Date(`${selectedDateStr}T23:59:59.999`).toISOString();

        isJumpingRef.current = true;

        setTimeout(async () => {
            if (onJumpToDate) {
                const result = await onJumpToDate(dayStart, dayEnd);
                if (result) {
                    const { anchorMessageId, isFallback } = result;
                    if (isFallback) {
                        showToast('No messages found on selected date. Showing nearest conversation.', 'success');
                    }
                    if (anchorMessageId) {
                        setJumpedMsgId(anchorMessageId);
                    } else {
                        isJumpingRef.current = false;
                    }
                } else {
                    isJumpingRef.current = false;
                }
            } else {
                isJumpingRef.current = false;
            }
        }, 50);
    };

    useEffect(() => {
        if (jumpedMsgId) {
            const element = document.getElementById(`msg-${jumpedMsgId}`);
            if (element) {
                element.scrollIntoView({ behavior: 'smooth', block: 'center' });
                const timer = setTimeout(() => {
                    setJumpedMsgId(null);
                }, 2000);
                return () => clearTimeout(timer);
            }
        }
    }, [jumpedMsgId, events]);

    const handleScroll = () => {
        if (!streamRef.current || loading) return;

        const el = streamRef.current;

        if (hasMore && el.scrollTop < 100) {
            onLoadMore?.();
        }

        const isNearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 100;
        if (hasMoreNewer && isNearBottom) {
            onLoadNewer?.();
        }
    };

    
    const mainStreamEvents = events.filter(event => !event.parentId);

    
    const mergedEvents = useMemo(() => {
        
        const transformedSystemEvents = systemEvents.map(sysEvent => ({
            id: `system-${sysEvent._id || sysEvent.timestamp}`,
            type: 'system_timeline',
            createdAt: sysEvent.timestamp,
            payload: {
                type: sysEvent.type,  
                userId: sysEvent.userId,
                timestamp: sysEvent.timestamp,
                userName: sysEvent.userName
            }
        }));

        
        const merged = [...mainStreamEvents, ...transformedSystemEvents];
        const sorted = merged.sort((a, b) => {
            const dateA = new Date(a.createdAt);
            const dateB = new Date(b.createdAt);
            return dateA - dateB;
        });

        
        
        
        
        // Search runs on the decrypted text in the browser (the server only has ciphertext).
        const q = searchQuery.trim().toLowerCase();
        if (q) {
            return sorted.filter(e => {
                const text = e.decryptedContent || e.payload?.text || e.text || '';
                const sender = e.sender?.username || e.senderName || '';
                const file = e.payload?.attachments?.[0]?.name || e.attachments?.[0]?.name || '';
                return [text, sender, file].some(v => String(v).toLowerCase().includes(q));
            });
        }

        if (showThreadsOnly) {
            const SYSTEM_TYPES = new Set(['system', 'channel-update', 'pin', 'member-joined', 'member-left', 'meeting']);
            return sorted.filter(e => {
                
                if (SYSTEM_TYPES.has(e.type)) return true;
                
                
                const count = (threadCounts[e.id] ?? 0) || (e.replyCount ?? 0);
                return count > 0;
            });
        }
        return sorted;
    }, [mainStreamEvents, systemEvents, showThreadsOnly, threadCounts, searchQuery]);

    
    // Day dividers follow Settings → Language & region (time zone and date order).
    const dateFmt = useDateFormatter();
    // Messages that arrive while the conversation is open fade and rise in; the history it
    // opened with, and older pages loaded by scrolling up, don't.
    const reducedMotion = useReducedMotion();
    const arrivedIds = useArrivals(
        events.map((e) => ({ id: e.id, tempId: e.payload?.clientTempId || e.clientTempId, at: e.createdAt || e.payload?.createdAt })),
        conversationId,
    );
    const msgInClass = motionClass('msg-in', reducedMotion);

    const { groupedEvents, dayLabels } = useMemo(() => {
        const grouped = {};
        const labels = {};
        mergedEvents.forEach(event => {
            const raw = event.createdAt || event.payload?.createdAt;
            const date = new Date(raw);
            
            if (!raw || isNaN(date.getTime())) return;
            const dateKey = dateFmt.dayKey(date);

            if (!grouped[dateKey]) {
                grouped[dateKey] = [];
                labels[dateKey] = dateFmt.dayHeading(date);
            }
            grouped[dateKey].push(event);
        });
        return { groupedEvents: grouped, dayLabels: labels };
    }, [mergedEvents, dateFmt]);

    
    const renderEvent = (event) => {
        switch (event.type) {
            case 'message':
            case 'checklist':
            
            
            case 'image':
            case 'video':
            case 'file':
            case 'voice':
            
            case 'contact':
                return conversationType === 'channel' ? (
                    <MessageEvent
                        key={event.id}
                        event={event}
                        actions={actions}
                        onThreadOpen={onThreadOpen}
                        onReply={onReply}
                        replyingTo={replyingTo}
                        onCancelReply={onCancelReply}
                        currentUserId={currentUserId}
                        openMsgMenuId={openMsgMenuId}
                        toggleMsgMenu={toggleMsgMenu}
                        setOpenMsgMenuId={setOpenMsgMenuId}
                        threadCounts={threadCounts} 
                    />
                ) : (
                    <MessageEvent
                        key={event.id}
                        event={event}
                        actions={actions}
                        isDM={true}
                        onThreadOpen={onThreadOpen}
                        onReply={onReply}
                        currentUserId={currentUserId}
                        openMsgMenuId={openMsgMenuId}
                        toggleMsgMenu={toggleMsgMenu}
                        setOpenMsgMenuId={setOpenMsgMenuId}
                        threadCounts={threadCounts} 
                    />
                );

            case 'poll':
                return (
                    <PollEvent
                        key={event.id}
                        event={event}
                        actions={actions}
                        currentUserId={currentUserId}
                    />
                );

            case 'integration':
                // GitHub / Jira bot posts (plaintext `integration` object + E2EE summary).
                return (
                    <IntegrationEvent
                        key={event.id}
                        event={event}
                        onThreadOpen={onThreadOpen}
                        threadCounts={threadCounts}
                    />
                );

            case 'meeting':
                return (
                    <MeetingEvent
                        key={event.id}
                        event={event}
                        currentUserId={currentUserId}
                    />
                );

            case 'system':
                return (
                    <SystemEvent
                        key={event.id}
                        event={event}
                        currentUserId={currentUserId}
                    />
                );

            case 'system_timeline':
                return (
                    <SystemEventItem
                        key={event.id}
                        event={event.payload}
                        currentUserId={currentUserId}
                        creatorName={creatorName}
                    />
                );

            default:
                logger.warn('[ConversationStream] Unknown event type:', event.type);
                return null;
        }
    };

    return (
        <div
            ref={streamRef}
            className="conversation-stream"
            onScroll={handleScroll}
            style={{
                flex: 1,
                overflowY: 'auto',
                padding: '0',
                display: 'flex',
                flexDirection: 'column',
                backgroundColor: 'var(--bg-primary)'
            }}
        >
            {}
            {searchQuery.trim() && (
                <div data-testid="search-results-banner" style={{
                    position: 'sticky', top: 0, zIndex: 10,
                    padding: '6px 12px', textAlign: 'center',
                    backgroundColor: 'var(--bg-active)', borderBottom: '1px solid var(--border-accent)',
                    fontSize: '12px', color: 'var(--accent)', fontWeight: 500,
                }}>
                    {mergedEvents.filter(e => e.type !== "system").length === 0
                        ? `No loaded messages match "${searchQuery.trim()}"`
                        : `Showing messages matching "${searchQuery.trim()}" (loaded history only)`}
                </div>
            )}
            {showThreadsOnly && (
                <div style={{
                    position: 'sticky', top: 0, zIndex: 10,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    gap: '6px', padding: '6px 12px',
                    backgroundColor: 'var(--bg-active)', borderBottom: '1px solid var(--border-accent)',
                    fontSize: '12px', color: 'var(--accent)', fontWeight: 500,
                }}>
                    <span>🧵</span>
                    <span>Showing only threaded messages — click the thread icon to see all messages</span>
                </div>
            )}

            {}
            {hasMore && (
                <div style={{ padding: '8px 16px', textAlign: 'center' }}>
                    {loading ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', padding: '8px 0' }}>
                            {[65, 80, 50].map((w, i) => (
                                <div key={i} style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
                                    <div style={{ width: '32px', height: '32px', borderRadius: '50%', backgroundColor: 'var(--bg-hover)', flexShrink: 0 }} />
                                    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                        <div style={{ display: 'flex', gap: '6px' }}>
                                            <div style={{ height: '10px', width: '80px', backgroundColor: 'var(--bg-hover)', borderRadius: 'var(--r-sm)' }} />
                                            <div style={{ height: '10px', width: '40px', backgroundColor: 'var(--bg-hover)', borderRadius: 'var(--r-sm)', opacity: 0.6 }} />
                                        </div>
                                        <div style={{ height: '12px', backgroundColor: 'var(--bg-hover)', borderRadius: 'var(--r-sm)', width: `${w}%` }} />
                                    </div>
                                </div>
                            ))}
                        </div>
                    ) : (
                        <button
                            onClick={() => onLoadMore?.()}
                            style={{ background: 'none', border: '1px solid var(--border-default)', borderRadius: 'var(--r-sm)', cursor: 'pointer', fontSize: '12px', color: 'var(--accent)', padding: '4px 16px', fontFamily: 'var(--font)', transition: '150ms ease' }}
                            onMouseEnter={e => e.currentTarget.style.borderColor = 'var(--border-accent)'}
                            onMouseLeave={e => e.currentTarget.style.borderColor = 'var(--border-default)'}
                        >
                            Load older messages
                        </button>
                    )}
                </div>
            )}

            {}
            {conversationType === 'channel' && channelCreatedAt && (() => {
                const cleanName = (channelName || 'this channel').replace(/^#+/, '');
                return (
                    <div style={{ padding: '2rem 1.5rem 1.25rem', borderBottom: '1px solid var(--border-subtle)' }}>
                        {}
                        <div style={{
                            width: 48, height: 48, borderRadius: 'var(--r-sm)',
                            backgroundColor: isPrivate ? 'rgba(120, 120, 128,0.08)' : 'var(--bg-active)',
                            border: '1px solid var(--border-accent)',
                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                            marginBottom: '12px',
                        }}>
                            {isPrivate
                                ? <Lock size={22} strokeWidth={2} style={{ color: 'var(--accent)' }} />
                                : <span style={{ fontSize: 24, fontWeight: 900, color: 'var(--accent)' }}>#</span>
                            }
                        </div>

                        <h2 style={{ fontSize: '1.15rem', fontWeight: 700, margin: '0 0 6px', color: 'var(--text-primary)' }}>
                            Welcome to {isPrivate ? '' : '#'}{cleanName}!
                        </h2>

                        <p style={{ fontSize: '13px', color: 'var(--text-muted)', margin: 0, lineHeight: 1.65 }}>
                            <span style={{ fontWeight: 600, color: 'var(--text-secondary)' }}>{isPrivate ? '' : '#'}{cleanName}</span>
                            {' '}was created by{' '}
                            <span style={{ fontWeight: 600, color: 'var(--text-secondary)' }}>
                                {String(currentUserId) === String(channelCreatedById)
                                    ? 'You'
                                    : (creatorName || 'Unknown')
                                }
                            </span>
                            {' '}on{' '}
                            {new Date(channelCreatedAt).toLocaleDateString('en-US', {
                                month: 'long', day: 'numeric', year: 'numeric'
                            })}.
                            {' '}This is the very beginning of the{' '}
                            <span style={{ fontWeight: 600, color: 'var(--accent)' }}>{isPrivate ? '' : '#'}{cleanName}</span>
                            {' '}channel.
                        </p>
                    </div>
                );
            })()}

            {}
            {conversationType === 'channel' && userJoinedAt &&
                String(currentUserId) !== String(channelCreatedById) && (
                    <div style={{ padding: '0 1rem' }}>
                        <JoinMarker date={userJoinedAt} memberInfo={{ userId: currentUserId }} currentUserId={currentUserId} />
                    </div>
                )}

            {/* Opening another conversation: its messages fade and rise in a little. */}
            <div key={conversationId || 'conversation'} className={motionClass('conv-in', reducedMotion)} style={{ padding: '0 1rem' }}>
                {Object.keys(groupedEvents).map(dateKey => {
                    
                    const eventsForDate = groupedEvents[dateKey].filter(
                        event => !(event.type === 'system_timeline' && event.payload.type === 'channel_created')
                    );

                    
                    if (eventsForDate.length === 0) return null;

                    return (
                        <div key={dateKey}>
                            {}
                            <div
                                className="date-divider"
                                style={{
                                    textAlign: 'center',
                                    margin: '1.5rem 0',
                                    position: 'relative'
                                }}
                            >
                                <span
                                    onClick={e => {
                                        const timeSinceLastBlur = Date.now() - lastBlurTimeRef.current;
                                        if (timeSinceLastBlur < 250) {
                                            return;
                                        }
                                        const parent = e.currentTarget.parentNode;
                                        const input = parent.querySelector('input[type="date"]');
                                        if (input) {
                                            input.focus();
                                            input.showPicker();
                                        }
                                    }}
                                    style={{
                                        background: 'var(--bg-active)',
                                        padding: '0.25rem 1rem',
                                        borderRadius: '1rem',
                                        fontSize: '0.75rem',
                                        color: 'var(--text-muted)',
                                        position: 'relative',
                                        zIndex: 1,
                                        cursor: 'pointer',
                                        userSelect: 'none',
                                        transition: 'background-color 0.2s, color 0.2s',
                                        border: '1px solid var(--border-default)'
                                    }}
                                    onMouseEnter={e => {
                                        e.currentTarget.style.backgroundColor = 'var(--bg-hover)';
                                        e.currentTarget.style.color = 'var(--text-primary)';
                                    }}
                                    onMouseLeave={e => {
                                        e.currentTarget.style.backgroundColor = 'var(--bg-active)';
                                        e.currentTarget.style.color = 'var(--text-muted)';
                                    }}
                                >
                                    {dayLabels[dateKey] || dateKey}
                                </span>
                                <input
                                    type="date"
                                    min={minDateString}
                                    max={maxDateString}
                                    onChange={handleDateChange}
                                    onBlur={() => {
                                        lastBlurTimeRef.current = Date.now();
                                    }}
                                    style={{
                                        position: 'absolute',
                                        top: '50%',
                                        left: '50%',
                                        transform: 'translate(-50%, -50%)',
                                        opacity: 0,
                                        width: '120px',
                                        height: '24px',
                                        pointerEvents: 'none',
                                        zIndex: -1
                                    }}
                                />
                                <div
                                    style={{
                                        position: 'absolute',
                                        top: '50%',
                                        left: 0,
                                        right: 0,
                                        height: '1px',
                                        background: 'var(--border-default)',
                                        zIndex: 0
                                    }}
                                />
                            </div>

                            {}
                            {eventsForDate.map((event, idx) => (
                                <div
                                    key={event.id || `event-${dateKey}-${idx}`}
                                    id={`msg-${event.id}`}
                                    className={[jumpedMsgId === event.id ? 'highlight-jump' : '', arrivedIds.has(String(event.id)) ? msgInClass : ''].filter(Boolean).join(' ')}
                                >
                                    {renderEvent(event)}
                                </div>
                            ))}

                            {}
                            {conversationType === 'channel' && channelMembers.map(member => {
                                const memberJoinDate = new Date(member.joinedAt).toLocaleDateString();
                                if (memberJoinDate === dateKey) {
                                    return (
                                        <div
                                            key={`join-${member.userId}`}
                                            style={{
                                                textAlign: 'center',
                                                padding: '0.5rem',
                                                fontSize: '0.75rem',
                                                color: 'var(--text-muted)'
                                            }}
                                        >
                                            <strong>{member.username}</strong> joined the channel
                                        </div>
                                    );
                                }
                                return null;
                            })}
                        </div>
                    )
                })}
            </div>

            {}
            {events.length === 0 && loading && !channelCreatedAt && (
                <div style={{ flex: 1, padding: '24px 16px', display: 'flex', flexDirection: 'column', gap: '24px' }}>
                    {[{ name: 22, line1: 68, line2: 0 }, { name: 18, line1: 50, line2: 35 }, { name: 24, line1: 80, line2: 55 }, { name: 20, line1: 45, line2: 0 }, { name: 22, line1: 72, line2: 40 }, { name: 16, line1: 58, line2: 0 }].map((row, i) => (
                        <div key={i} style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
                            <div style={{ width: '32px', height: '32px', borderRadius: '50%', backgroundColor: 'var(--bg-hover)', flexShrink: 0 }} />
                            <div style={{ flex: 1, maxWidth: '70%', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px' }}>
                                    <div style={{ height: '10px', width: `${row.name * 4}px`, backgroundColor: 'var(--bg-hover)', borderRadius: 'var(--r-sm)' }} />
                                    <div style={{ height: '8px', width: '40px', backgroundColor: 'var(--bg-hover)', borderRadius: 'var(--r-sm)', opacity: 0.6 }} />
                                </div>
                                <div style={{ height: '14px', backgroundColor: 'var(--bg-hover)', borderRadius: 'var(--r-sm)', width: `${row.line1}%` }} />
                                {row.line2 > 0 && <div style={{ height: '14px', backgroundColor: 'var(--bg-hover)', borderRadius: 'var(--r-sm)', width: `${row.line2}%`, opacity: 0.7 }} />}
                            </div>
                        </div>
                    ))}
                </div>
            )}

            {}
            {events.length === 0 && !loading && !channelCreatedAt && (
                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '48px 24px', textAlign: 'center', userSelect: 'none' }}>
                    <div style={{
                        width: 52, height: 52, borderRadius: 'var(--r-sm)',
                        backgroundColor: 'var(--bg-active)', border: '1px solid var(--border-accent)',
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        marginBottom: '16px',
                    }}>
                        {conversationType === 'channel'
                            ? <Hash size={24} strokeWidth={2} style={{ color: 'var(--accent)' }} />
                            : <span style={{ fontSize: 24 }}>💬</span>
                        }
                    </div>
                    <h3 style={{ fontSize: '15px', fontWeight: 700, margin: '0 0 6px', color: 'var(--text-primary)', fontFamily: 'var(--font)' }}>
                        {conversationType === 'channel'
                            ? (channelName ? `Start of #${channelName.replace(/^#+/, '')}` : 'No messages yet')
                            : 'No messages yet'
                        }
                    </h3>
                    <p style={{ fontSize: '13px', color: 'var(--text-muted)', maxWidth: 280, margin: '0 auto', lineHeight: 1.65, fontFamily: 'var(--font)' }}>
                        {conversationType === 'channel'
                            ? 'Be the first to say something!'
                            : 'Send a message to start the conversation.'
                        }
                    </p>
                </div>
            )}

            {}

            {hasMoreNewer && (
                <div style={{ padding: '8px 16px', textAlign: 'center' }}>
                    {loading ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', padding: '8px 0' }}>
                            {[50, 80, 65].map((w, i) => (
                                <div key={i} style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
                                    <div style={{ width: '32px', height: '32px', borderRadius: '50%', backgroundColor: 'var(--bg-hover)', flexShrink: 0 }} />
                                    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                        <div style={{ display: 'flex', gap: '6px' }}>
                                            <div style={{ height: '10px', width: '80px', backgroundColor: 'var(--bg-hover)', borderRadius: 'var(--r-sm)' }} />
                                            <div style={{ height: '10px', width: '40px', backgroundColor: 'var(--bg-hover)', borderRadius: 'var(--r-sm)', opacity: 0.6 }} />
                                        </div>
                                        <div style={{ height: '12px', backgroundColor: 'var(--bg-hover)', borderRadius: 'var(--r-sm)', width: `${w}%` }} />
                                    </div>
                                </div>
                            ))}
                        </div>
                    ) : (
                        <button
                            onClick={() => onLoadNewer?.()}
                            style={{ background: 'none', border: '1px solid var(--border-default)', borderRadius: 'var(--r-sm)', cursor: 'pointer', fontSize: '12px', color: 'var(--accent)', padding: '4px 16px', fontFamily: 'var(--font)', transition: '150ms ease' }}
                            onMouseEnter={e => e.currentTarget.style.borderColor = 'var(--border-accent)'}
                            onMouseLeave={e => e.currentTarget.style.borderColor = 'var(--border-default)'}
                        >
                            Load newer messages
                        </button>
                    )}
                </div>
            )}

            <div ref={bottomRef} />
        </div>
    );
}

export default ConversationStream;
