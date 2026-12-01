import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from "react";
import { setOnTokenRefreshed, refreshAccessToken, API_BASE } from '@services/api';
import api from '@services/api';
import { getDeviceMetadata, getDeviceId } from '../utils/deviceId';
import logger from '../utils/logger';
import { clearAllAiHistory } from '../utils/aiChatHistoryStorage';
import { IS_SITE } from '../appMode/env';

export const AuthContext = createContext(null);

// Login responds with `id` while /me responds with `_id`; components read either,
// so every stored user carries both.
const withIds = (u) => {
  if (!u || typeof u !== 'object') return u;
  const id = u._id || u.id;
  return id && (!u._id || !u.id) ? { ...u, _id: id, id } : u;
};

export const AuthProvider = ({ children }) => {
  const [user, setUserState] = useState(null);
  const setUser = useCallback((next) => {
    setUserState((prev) => withIds(typeof next === 'function' ? next(prev) : next));
  }, []);
  const [loading, setLoading] = useState(true);
  
  const [encryptionReady, setEncryptionReady] = useState(false);
  
  const [requiresPassword, setRequiresPassword] = useState(false);
  
  const [accessToken, setAccessToken] = useState(() => {
    return localStorage.getItem("accessToken") || null;
  });

  
  
  
  
  
  const silentRefresh = async () => {
    try {
      const token = await refreshAccessToken();
      setAccessToken(token);
      logger.debug('✅ [SILENT REFRESH] New access token obtained');
      return token;
    } catch (refreshErr) {
      logger.warn('⚠️ [SILENT REFRESH] Failed:', refreshErr?.response?.status || refreshErr?.message);
      return null;
    }
  };

  const loadUser = async () => {
    try {
      
      let token = localStorage.getItem("accessToken");

      if (!token) {
        logger.debug('🔄 [LOAD USER] No access token in storage — attempting silent refresh via cookie...');
        token = await silentRefresh();

        if (!token) {
          
          logger.debug('ℹ️ [LOAD USER] No valid session — user is logged out');
          setUser(null);
          setAccessToken(null);
          setLoading(false);
          return;
        }
      } else {
        setAccessToken(token);
      }

      
      const res = await fetch(`${API_BASE}/api/auth/me`, {
        credentials: "include",
        headers: {
          Authorization: `Bearer ${token}`,
          'X-Device-Id': getDeviceId(),
        },
      });

      
      if (res.status === 401) {
        logger.debug('🔄 [LOAD USER] Access token rejected by /me — attempting silent refresh...');
        const newToken = await silentRefresh();

        if (!newToken) {
          
          logger.warn('⚠️ [LOAD USER] Silent refresh failed after /me 401 — clearing session');
          setUser(null);
          setAccessToken(null);
          localStorage.removeItem("accessToken");
          setLoading(false);
          return;
        }

        
        const retryRes = await fetch(`${API_BASE}/api/auth/me`, {
          credentials: "include",
          headers: { Authorization: `Bearer ${newToken}`, 'X-Device-Id': getDeviceId() },
        });

        if (!retryRes.ok) {
          logger.warn('⚠️ [LOAD USER] /me still failed after refresh — clearing session');
          setUser(null);
          setAccessToken(null);
          localStorage.removeItem("accessToken");
          setLoading(false);
          return;
        }

        const data = await retryRes.json();
        setUser(data);
        initializeEncryption(data);
        return;
      }

      if (res.ok) {
        const data = await res.json();
        setUser(data);
        initializeEncryption(data);
      } else {
        
        logger.warn(`⚠️ [LOAD USER] /me returned ${res.status} — clearing access token`);
        setUser(null);
        setAccessToken(null);
        localStorage.removeItem("accessToken");
      }
    } catch (err) {
      logger.error("❌ Error loading user:", err);
      setUser(null);
      setAccessToken(null);
      localStorage.removeItem("accessToken");
    } finally {
      setLoading(false);
    }
  };

  
  
  
  const initializeEncryption = (data, opts = {}) => {
    (async () => {
      try {
        const userId = data._id || data.id || data.sub;
        if (!userId) {
          logger.warn('⚠️ [PHASE 1] No user ID found, skipping initialization');
          return;
        }

        const identityKeyService = (await import('../services/identityKeyService')).default;
        const result = await identityKeyService.initializeIdentityKeys(userId, opts.password || null, {
          wrappedUmek: opts.wrappedUmek || null,
          ephemeralPrivateKey: opts.ephemeralPrivateKey || null,
        });

        if (result?.status === 'PASSWORD_REQUIRED') {
          
          logger.debug('🔐 [PHASE 1] Password-protected identity - cache missing, encryption deferred');
          setEncryptionReady(false);
          setRequiresPassword(true);
          return;
        }

        if (result?.status === 'READY') {
          logger.debug('✅ [PHASE 1] Identity keys ready (from cache or newly generated)');
          setEncryptionReady(true);
          setRequiresPassword(false);

          
          fetch(`${API_BASE}/api/v2/conversations/repair-access`, {
            method: 'POST',
            credentials: 'include',
            headers: {
              Authorization: `Bearer ${localStorage.getItem('accessToken')}`,
              'Content-Type': 'application/json'
            }
          })
            .then(res => res.json())
            .then(data => logger.debug('✅ [AUTO-REPAIR] Completed:', data))
            .catch(() => { });
        }
      } catch (err) {
        const isServerError = err.message && (
          err.message.includes('500') ||
          err.message.includes('Failed to unwrap UMEK') ||
          err.message.includes('Crypto state fetch failed')
        );

        if (isServerError) {
          
          
          logger.warn('⚠️ [PHASE 1] Transient server error during encryption init (not a password issue):', err.message);
          setEncryptionReady(false);
          
          return;
        }

        logger.error('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
        logger.error('❌ [PHASE 1] HARD crypto failure:', err);
        logger.error('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
        
        setEncryptionReady(false);
        setRequiresPassword(true);
      }
    })();
  };

  const loadUserOnce = useRef(null);
  loadUserOnce.current = () => loadUser();

  useEffect(() => {
    
    setOnTokenRefreshed((newToken) => {
      setAccessToken(newToken);
    });

    
    
    const handleForceLogout = () => {
      logger.warn('🔴 [AUTH] Force logout event received from API interceptor');
      logoutRef.current();
    };
    window.addEventListener('auth:force-logout', handleForceLogout);

    // The product website has no server: nobody is signed in there.
    if (IS_SITE) setLoading(false);
    else loadUserOnce.current();

    return () => {
      window.removeEventListener('auth:force-logout', handleForceLogout);
    };
  }, []); 

  
  
  
  
  
  
  const currentUserIdRef = useRef(null);
  useEffect(() => {
    currentUserIdRef.current = user ? (user._id || user.id || user.sub || null) : null;
  }, [user]);

  // Once encryption is unlocked, give the server its copy of any older chat key only this
  // account holds, so the other members can be handed the key without this person having to
  // open each of those chats first.
  useEffect(() => {
    if (!encryptionReady || IS_SITE) return undefined;
    const timer = setTimeout(() => {
      import('../services/conversationKeyService')
        .then(({ default: keys }) => keys.healServerCopies())
        .catch((err) => logger.warn('[E2EE] Server copies not checked:', err?.message));
    }, 3000);
    return () => clearTimeout(timer);
  }, [encryptionReady]);

  const refreshUserKey = user ? (user._id || user.id || 'anon') : null;
  useEffect(() => {
    if (!refreshUserKey) {
      return; 
    }

    
    
    
    const REFRESH_INTERVAL = 10 * 60 * 1000; 

    logger.debug('⏰ [TOKEN REFRESH] Setting up automatic refresh every 10 minutes');

    const refreshInterval = setInterval(async () => {
      try {
        logger.debug('🔄 [TOKEN REFRESH] Attempting automatic token refresh...');

        
        const existingToken = localStorage.getItem('accessToken');
        if (!existingToken) {
          logger.debug('⏭️ [TOKEN REFRESH] No access token in storage, skipping proactive refresh');
          return;
        }

        await refreshAccessToken();
        logger.debug('✅ [TOKEN REFRESH] Access token refreshed successfully');
      } catch (error) {
        
        logger.warn('⚠️ [TOKEN REFRESH] Proactive refresh failed (will retry on next API call via interceptor — NOT logging out):', error.message);
      }
    }, REFRESH_INTERVAL);

    
    return () => {
      logger.debug('🛑 [TOKEN REFRESH] Clearing automatic refresh interval');
      clearInterval(refreshInterval);
    };
  }, [refreshUserKey]); 

  
  
  
  /**
   * Takes a session from any sign-in answer (password, Google, passkey, SSO, QR, or a pending
   * sign-in finished at /api/auth/signin/continue): keeps the token, sets the user and opens the
   * message keys. password: typed by the person (moves old password-protected keys to automatic
   * unlock). keys + ephemeralPrivateKey: the key a QR sign-in handed over.
   */
  const adoptSession = (data, { password = null, ephemeralPrivateKey = null } = {}) => {
    if (data?.accessToken) {
      localStorage.setItem("accessToken", data.accessToken);
      setAccessToken(data.accessToken);
    }
    if (!data?.user || typeof data.user !== 'object') return data;
    const userWithCompany = { ...data.user };
    if (data.company) userWithCompany.company = data.company;
    setUser(userWithCompany);
    const userId = data.user._id || data.user.id;
    if (userId) {
      initializeEncryption({ _id: userId }, {
        password,
        wrappedUmek: data.keys || null,
        ephemeralPrivateKey,
        token: data.accessToken,
      });
    }
    return data;
  };

  // `otp` is the authenticator code, sent on the second try when the server answers { requires2FA }.
  const login = async (email, password, otp) => {
    try {
      
      const deviceMetadata = getDeviceMetadata();

      const response = await api.post(
        '/api/auth/login',
        {
          email,
          password,
          ...(otp ? { otp } : {}),
          ...deviceMetadata  
        }
      );

      const { data } = response;
      if (!data || !data.user || typeof data.user !== 'object') {
        throw new Error('Invalid user data received from login');
      }
      sessionStorage.setItem("lastLoginAttempt", Date.now().toString());
      adoptSession(data, { password });
      return data;
    } catch (error) {
      
      const err = new Error(error.response?.data?.message || error.message || "Login failed");
      if (error.response) {
        err.response = error.response;  
      }
      throw err;
    }
  };

  
  
  
  const logout = useCallback(async () => {
    const loggedOutUserId = currentUserIdRef.current;
    try {
      await api.post('/api/auth/logout', {});
    } catch (err) {
      logger.error("Logout error:", err);
    }

    setUser(null);
    setAccessToken(null);
    localStorage.removeItem("accessToken");
    sessionStorage.removeItem("lastLoginAttempt");
    clearAllAiHistory();

    
    setEncryptionReady(false);

    // The device id is kept: this is still the same device, so signing back in must not look
    // like a new one (and send a "new sign-in" email). Only a revoked device gets a new id.

    
    
    
    window.dispatchEvent(new CustomEvent('auth:logout', { detail: { userId: loggedOutUserId } }));
  }, [setUser]); 

  
  const logoutRef = useRef(logout);
  useEffect(() => {
    logoutRef.current = logout;
  }, [logout]);

  
  
  
  const updateProfile = async (updates) => {
    const res = await fetch(`${API_BASE}/api/auth/me`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      credentials: "include",
      body: JSON.stringify(updates),
    });

    const data = await res.json();

    if (!res.ok) throw new Error(data.message);

    setUser(data.user);
    return data;
  };

  
  
  
  const updatePassword = async (oldPassword, newPassword) => {
    const res = await fetch(`${API_BASE}/api/auth/me/password`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      credentials: "include",
      body: JSON.stringify({ oldPassword, newPassword }),
    });

    const data = await res.json();
    if (!res.ok) throw new Error(data.message);

    return data;
  };

  
  
  
  
  const unlockEncryption = async (password) => {
    if (!user) {
      throw new Error('No user logged in');
    }

    const userId = user._id || user.id || user.sub;
    if (!userId) {
      throw new Error('Invalid user ID');
    }

    
    const identityKeyService = (await import('../services/identityKeyService')).default;

    
    
    try {
      const resultNoPass = await identityKeyService.initializeIdentityKeys(userId, null);
      if (resultNoPass?.status === 'READY') {
        setRequiresPassword(false);
        setEncryptionReady(true);
        logger.debug('✅ [UNLOCK] Encryption unlocked via server KEK (no password needed)');
        return;
      }
    } catch (serverKekErr) {
      
      
      logger.warn('⚠️ [UNLOCK] Server KEK unlock failed, trying password:', serverKekErr.message);
    }

    
    const result = await identityKeyService.initializeIdentityKeys(userId, password);

    
    if (result?.status === 'PASSWORD_REQUIRED') {
      throw new Error('Incorrect password');
    }

    
    if (result?.status === 'READY') {
      setRequiresPassword(false);
      setEncryptionReady(true);
      logger.debug('✅ [UNLOCK] Encryption unlocked successfully');
    }
  };

  // After a password reset the old encryption key can't be opened. Set encryption up again
  // with the current password (the server checks it) and get conversation access back.
  const resetEncryptionKeys = async (password) => {
    const userId = user?._id || user?.id || user?.sub;
    if (!userId) throw new Error('No user logged in');
    const identityKeyService = (await import('../services/identityKeyService')).default;
    const result = await identityKeyService.resetIdentityKeys(userId, password);
    if (result?.status === 'READY') {
      setRequiresPassword(false);
      setEncryptionReady(true);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        setUser,        
        loading,
        accessToken,
        encryptionReady, 
        requiresPassword, 
        unlockEncryption, 
        resetEncryptionKeys,
        retryEncryption: () => { if (user) initializeEncryption(user); },
        adoptSession,
        login,
        logout,
        loadUser,
        refreshUser: loadUser, 
        updateProfile,
        updatePassword,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
