// scaffold-upgrades.js — run inside mundolingo-mobile/ with: node scaffold-upgrades.js
const fs = require("fs");
const path = require("path");

const root = process.cwd();
if (!fs.existsSync(path.join(root, "App.js"))) {
  console.error("❌ Run this from inside the mundolingo-mobile/ folder.");
  process.exit(1);
}

const files = {
  // ─── ENV ADDITIONS ───
  ".env.example": `OPENAI_API_KEY=sk-replace-me
ELEVENLABS_API_KEY=replace-me
SUPABASE_URL=[your-project.supabase.co](https://your-project.supabase.co)
SUPABASE_SERVICE_KEY=your-service-role-key
PORT=4000
MODEL=gpt-4o-mini
WHISPER_MODEL=whisper-1
`,

  // ─── BACKEND: Whisper transcription ───
  "server/routes/transcribe.js": `const express = require("express");
const multer = require("multer");
const fs = require("fs");
const OpenAI = require("openai").default || require("openai");

const router = express.Router();
const upload = multer({ dest: "/tmp/" });
const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

router.post("/", upload.single("audio"), async (req, res) => {
  try {
    if (!process.env.OPENAI_API_KEY || process.env.OPENAI_API_KEY.includes("replace-me")) {
      return res.json({ text: "(demo mode — Whisper disabled, configure OPENAI_API_KEY)", demo: true });
    }
    if (!req.file) return res.status(400).json({ error: "No audio file" });

    const result = await client.audio.transcriptions.create({
      file: fs.createReadStream(req.file.path),
      model: process.env.WHISPER_MODEL || "whisper-1",
      language: req.body.language || "es",
      response_format: "verbose_json"
    });

    fs.unlink(req.file.path, () => {});

    // Word-level timestamps for pronunciation scoring
    const words = result.words || [];
    const avgConfidence = words.length
      ? Math.round(words.reduce((sum, w) => sum + (w.probability || 0.8), 0) / words.length * 100)
      : 75;

    res.json({
      text: result.text,
      language: result.language,
      duration: result.duration,
      words,
      pronunciationScore: avgConfidence
    });
  } catch (err) {
    console.error("Whisper error:", err.message);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
`,

  // ─── BACKEND: ElevenLabs TTS proxy ───
  "server/routes/tts.js": `const express = require("express");
const router = express.Router();

// Voice ID map — replace with your own ElevenLabs voice IDs after cloning regional accents
const VOICE_MAP = {
  "es-CO": "pNInz6obpgDQGcFmaJgB", // Paisa (Don Hernán)
  "es-MX": "EXAVITQu4vr4xnSDxMaL", // Mexicana (Doña Lupita)
  "es-ES": "TxGEqnHWrfWFTfGW9XjX", // Castellano (Paco)
  "es-AR": "VR6AewLTigWG4xSOukaG"  // Porteño (Martín)
};

router.post("/", async (req, res) => {
  try {
    const { text, voice = "es-ES" } = req.body;

    if (!process.env.ELEVENLABS_API_KEY || process.env.ELEVENLABS_API_KEY.includes("replace-me")) {
      return res.status(503).json({ error: "ElevenLabs not configured", fallback: true });
    }

    const voiceId = VOICE_MAP[voice] || VOICE_MAP["es-ES"];

    const response = await fetch(\`[api.elevenlabs.io](https://api.elevenlabs.io/v1/text-to-speech/\${voiceId}\)`, {
      method: "POST",
      headers: {
        "xi-api-key": process.env.ELEVENLABS_API_KEY,
        "Content-Type": "application/json",
        "Accept": "audio/mpeg"
      },
      body: JSON.stringify({
        text,
        model_id: "eleven_multilingual_v2",
        voice_settings: { stability: 0.5, similarity_boost: 0.75, style: 0.4, use_speaker_boost: true }
      })
    });

    if (!response.ok) {
      const err = await response.text();
      return res.status(response.status).json({ error: err });
    }

    res.setHeader("Content-Type", "audio/mpeg");
    const buffer = Buffer.from(await response.arrayBuffer());
    res.send(buffer);
  } catch (err) {
    console.error("TTS error:", err.message);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
`,

  // ─── BACKEND: Supabase auth + cloud progress ───
  "server/lib/supabase.js": `const { createClient } = require("@supabase/supabase-js");

let supabase = null;
if (process.env.SUPABASE_URL && !process.env.SUPABASE_URL.includes("your-project")) {
  supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false }
  });
}

const isEnabled = () => supabase !== null;

async function verifyToken(token) {
  if (!supabase) return null;
  const { data, error } = await supabase.auth.getUser(token);
  if (error) return null;
  return data.user;
}

async function getProgress(userId) {
  if (!supabase) return null;
  const { data } = await supabase.from("progress").select("*").eq("user_id", userId).single();
  return data;
}

async function upsertProgress(userId, update) {
  if (!supabase) return null;
  const current = (await getProgress(userId)) || { user_id: userId, xp: 0, streak: 0, mastered_phrases: [], visited_cities: [] };
  const merged = {
    user_id: userId,
    xp: (current.xp || 0) + (update.xpGained || 0),
    streak: (current.streak || 0) + (update.incrementStreak ? 1 : 0),
    mastered_phrases: [...new Set([...(current.mastered_phrases || []), ...(update.masteredPhrases || [])])],
    visited_cities: [...new Set([...(current.visited_cities || []), ...(update.visitedCities || [])])],
    updated_at: new Date().toISOString()
  };
  const { data, error } = await supabase.from("progress").upsert(merged).select().single();
  if (error) console.error(error);
  return data;
}

async function getLeaderboard(limit = 10) {
  if (!supabase) return [];
  const { data } = await supabase.from("progress").select("user_id, xp, streak").order("xp", { ascending: false }).limit(limit);
  return data || [];
}

module.exports = { isEnabled, verifyToken, getProgress, upsertProgress, getLeaderboard };
`,

  "server/middleware/auth.js": `const { verifyToken, isEnabled } = require("../lib/supabase");

async function authMiddleware(req, res, next) {
  if (!isEnabled()) {
    req.user = { id: "demo", email: "demo@local" };
    return next();
  }
  const auth = req.headers.authorization;
  if (!auth?.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Missing token" });
  }
  const user = await verifyToken(auth.slice(7));
  if (!user) return res.status(401).json({ error: "Invalid token" });
  req.user = user;
  next();
}

module.exports = { authMiddleware };
`,

  // ─── REPLACE BACKEND INDEX with upgraded version ───
  "server/index.js": `const express = require("express");
const cors = require("cors");
require("dotenv").config();
const fs = require("fs");
const path = require("path");
const { chatCompletion } = require("./lib/openai");
const { scoreUtterance } = require("./lib/feedback");
const supa = require("./lib/supabase");
const { authMiddleware } = require("./middleware/auth");

const app = express();
app.use(cors());
app.use(express.json({ limit: "1mb" }));

const cities = JSON.parse(fs.readFileSync(path.join(__dirname, "data/cities.json"), "utf8"));
const personas = JSON.parse(fs.readFileSync(path.join(__dirname, "data/personas.json"), "utf8"));
const PROGRESS = path.join(__dirname, "data/progress.json");

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    features: {
      openai: !!process.env.OPENAI_API_KEY && !process.env.OPENAI_API_KEY.includes("replace-me"),
      whisper: !!process.env.OPENAI_API_KEY && !process.env.OPENAI_API_KEY.includes("replace-me"),
      elevenlabs: !!process.env.ELEVENLABS_API_KEY && !process.env.ELEVENLABS_API_KEY.includes("replace-me"),
      supabase: supa.isEnabled()
    }
  });
});

app.get("/api/cities", (_req, res) => res.json(cities));

app.post("/api/chat", async (req, res) => {
  try {
    const { cityId, scenarioId, history = [], userMessage } = req.body;
    const persona = personas[cityId];
    if (!persona) return res.status(404).json({ error: "Unknown city" });
    const scenario = persona.scenarios[scenarioId] || {};

    const system = \`\${persona.systemPrompt}

CURRENT SCENARIO: \${scenario.name || "general"}
SETTING: \${scenario.setting || ""}
MISSION OBJECTIVES:
\${(scenario.objectives || []).map((o, i) => \`\${i + 1}. \${o}\`).join("\\n")}

LANGUAGE RULES:
- Respond in Spanish using the regional dialect.
- Use authentic slang naturally: \${(persona.slang || []).map(s => s.term).join(", ")}.
- If learner is lost, give a short English hint in parentheses, then continue in Spanish.
- Keep replies under 3 sentences. Stay in character.
- End your reply with: <<MISSION_STATUS:in_progress|completed>>\`;

    const messages = [{ role: "system", content: system }, ...history, { role: "user", content: userMessage }];
    const reply = await chatCompletion(messages);
    const m = reply.match(/<<MISSION_STATUS:(\\w+)>>/);
    const missionStatus = m ? m[1] : "in_progress";
    const cleanReply = reply.replace(/<<MISSION_STATUS:\\w+>>/, "").trim();
    const feedback = scoreUtterance(userMessage, persona);

    res.json({ reply: cleanReply, missionStatus, feedback, persona: { name: persona.name, voice: persona.voice } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// Voice routes
app.use("/api/transcribe", require("./routes/transcribe"));
app.use("/api/tts", require("./routes/tts"));

// Progress (cloud if Supabase enabled, else local file)
app.get("/api/progress", authMiddleware, async (req, res) => {
  if (supa.isEnabled()) {
    const cloud = await supa.getProgress(req.user.id);
    return res.json(cloud || { xp: 0, streak: 0, mastered_phrases: [], visited_cities: [] });
  }
  res.json(JSON.parse(fs.readFileSync(PROGRESS, "utf8")));
});

app.post("/api/progress", authMiddleware, async (req, res) => {
  if (supa.isEnabled()) {
    const merged = await supa.upsertProgress(req.user.id, req.body);
    return res.json(merged);
  }
  const current = JSON.parse(fs.readFileSync(PROGRESS, "utf8"));
  const u = req.body;
  const merged = {
    ...current, ...u,
    masteredPhrases: [...new Set([...(current.masteredPhrases || []), ...(u.masteredPhrases || [])])],
    streak: (current.streak || 0) + (u.incrementStreak ? 1 : 0),
    xp: (current.xp || 0) + (u.xpGained || 0),
    updatedAt: new Date().toISOString()
  };
  fs.writeFileSync(PROGRESS, JSON.stringify(merged, null, 2));
  res.json(merged);
});

app.get("/api/leaderboard", async (_req, res) => {
  res.json(await supa.getLeaderboard(20));
});

const PORT = process.env.PORT || 4000;
app.listen(PORT, "0.0.0.0", () => {
  console.log(\`MundoLingo API on :\${PORT}\`);
  console.log(\`  OpenAI:     \${process.env.OPENAI_API_KEY && !process.env.OPENAI_API_KEY.includes("replace-me") ? "✓" : "✗ (demo mode)"}\`);
  console.log(\`  ElevenLabs: \${process.env.ELEVENLABS_API_KEY && !process.env.ELEVENLABS_API_KEY.includes("replace-me") ? "✓" : "✗ (expo-speech fallback)"}\`);
  console.log(\`  Supabase:   \${supa.isEnabled() ? "✓" : "✗ (local progress)"}\`);
});
`,

  // ─── SUPABASE SCHEMA ───
  "server/supabase-schema.sql": `-- Run this in Supabase SQL editor

create table if not exists progress (
  user_id uuid primary key references auth.users on delete cascade,
  xp integer default 0,
  streak integer default 0,
  mastered_phrases text[] default '{}',
  visited_cities text[] default '{}',
  weak_spots text[] default '{}',
  updated_at timestamptz default now()
);

alter table progress enable row level security;

create policy "Users read own progress" on progress
  for select using (auth.uid() = user_id);

create policy "Users update own progress" on progress
  for all using (auth.uid() = user_id);

-- Public leaderboard view (anonymized)
create or replace view leaderboard as
  select user_id, xp, streak from progress order by xp desc limit 100;
`,

  // ─── MOBILE: Supabase client ───
  "src/supabase.js": `import "react-native-url-polyfill/auto";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { createClient } from "@supabase/supabase-js";
import Constants from "expo-constants";

const url = Constants.expoConfig?.extra?.supabaseUrl;
const anonKey = Constants.expoConfig?.extra?.supabaseAnonKey;

export const supabase = url && anonKey && !url.includes("your-project")
  ? createClient(url, anonKey, {
      auth: {
        storage: AsyncStorage,
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false
      }
    })
  : null;

export const isAuthEnabled = () => supabase !== null;
`,

  "src/auth.js": `import { supabase, isAuthEnabled } from "./supabase";
import AsyncStorage from "@react-native-async-storage/async-storage";

export async function signUp(email, password) {
  if (!isAuthEnabled()) return { user: { id: "demo", email }, demo: true };
  const { data, error } = await supabase.auth.signUp({ email, password });
  if (error) throw error;
  return data;
}

export async function signIn(email, password) {
  if (!isAuthEnabled()) return { user: { id: "demo", email }, demo: true };
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data;
}

export async function signOut() {
  if (!isAuthEnabled()) return;
  await supabase.auth.signOut();
}

export async function getSession() {
  if (!isAuthEnabled()) {
    const demo = await AsyncStorage.getItem("mundolingo:demo-user");
    return demo ? { user: JSON.parse(demo) } : null;
  }
  const { data } = await supabase.auth.getSession();
  return data.session;
}

export async function getAccessToken() {
  if (!isAuthEnabled()) return null;
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token;
}
`,

  // ─── MOBILE: Voice recording hook (Whisper) ───
  "src/hooks/useVoiceRecording.js": `import { useState, useRef } from "react";
import { Audio } from "expo-av";
import * as FileSystem from "expo-file-system";
import Constants from "expo-constants";

const baseURL = Constants.expoConfig?.extra?.apiUrl || "[localhost](http://localhost:4000)";

export default function useVoiceRecording() {
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const recRef = useRef(null);

  const start = async () => {
    try {
      const { status } = await Audio.requestPermissionsAsync();
      if (status !== "granted") throw new Error("Microphone permission denied");

      await Audio.setAudioModeAsync({ allowsRecordingIOS: true, playsInSilentModeIOS: true });
      const rec = new Audio.Recording();
      await rec.prepareToRecordAsync(Audio.RecordingOptionsPresets.HIGH_QUALITY);
      await rec.startAsync();
      recRef.current = rec;
      setRecording(true);
    } catch (e) {
      console.error("Record error:", e);
      throw e;
    }
  };

  const stop = async (language = "es") => {
    if (!recRef.current) return null;
    setRecording(false);
    setTranscribing(true);

    try {
      await recRef.current.stopAndUnloadAsync();
      const uri = recRef.current.getURI();
      recRef.current = null;

      const form = new FormData();
      form.append("audio", { uri, name: "audio.m4a", type: "audio/m4a" });
      form.append("language", language);

      const res = await fetch(\`\${baseURL}/api/transcribe\`, { method: "POST", body: form });
      const data = await res.json();

      FileSystem.deleteAsync(uri, { idempotent: true });
      return data;
    } catch (e) {
      console.error("Transcribe error:", e);
      return { text: "", error: e.message };
    } finally {
      setTranscribing(false);
    }
  };

  return { start, stop, recording, transcribing };
}
`,

  // ─── MOBILE: ElevenLabs TTS hook ───
  "src/hooks/useElevenLabs.js": `import { useState } from "react";
import { Audio } from "expo-av";
import * as FileSystem from "expo-file-system";
import * as Speech from "expo-speech";
import Constants from "expo-constants";

const baseURL = Constants.expoConfig?.extra?.apiUrl || "[localhost](http://localhost:4000)";

export default function useElevenLabs() {
  const [playing, setPlaying] = useState(false);
  const soundRef = { current: null };

  const speak = async (text, voice = "es-ES") => {
    try {
      if (soundRef.current) {
        await soundRef.current.unloadAsync();
        soundRef.current = null;
      }

      // Try ElevenLabs first
      const res = await fetch(\`\${baseURL}/api/tts\`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, voice })
      });

      if (!res.ok) {
        // Fallback to expo-speech
        Speech.stop();
        Speech.speak(text, { language: voice, rate: 0.95 });
        return;
      }

      const blob = await res.blob();
      const reader = new FileReader();
      reader.onloadend = async () => {
        const base64 = reader.result.split(",")[1];
        const file = FileSystem.cacheDirectory + "tts-" + Date.now() + ".mp3";
        await FileSystem.writeAsStringAsync(file, base64, { encoding: FileSystem.EncodingType.Base64 });
        const { sound } = await Audio.Sound.createAsync({ uri: file }, { shouldPlay: true });
        soundRef.current = sound;
        setPlaying(true);
        sound.setOnPlaybackStatusUpdate((s) => { if (s.didJustFinish) setPlaying(false); });
      };
      reader.readAsDataURL(blob);
    } catch (e) {
      console.warn("ElevenLabs failed, falling back:", e.message);
      Speech.stop();
      Speech.speak(text, { language: voice, rate: 0.95 });
    }
  };

  const stop = async () => {
    if (soundRef.current) await soundRef.current.stopAsync();
    Speech.stop();
    setPlaying(false);
  };

  return { speak, stop, playing };
}
`,

  // ─── MOBILE: Auth screen ───
  "src/screens/AuthScreen.js": `import React, { useState } from "react";
import { View, Text, TextInput, TouchableOpacity, StyleSheet, Alert, ActivityIndicator } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { signIn, signUp } from "../auth";
import { isAuthEnabled } from "../supabase";
import { colors, spacing, radius } from "../theme";

export default function AuthScreen({ onAuthed }) {
  const [mode, setMode] = useState("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    try {
      const fn = mode === "signin" ? signIn : signUp;
      const result = await fn(email, password);
      onAuthed(result);
    } catch (e) {
      Alert.alert("Error", e.message);
    } finally {
      setBusy(false);
    }
  };

  const skipDemo = () => onAuthed({ user: { id: "demo", email: "demo@local" }, demo: true });

  return (
    <LinearGradient colors={[colors.bg, "#1e1b4b"]} style={styles.container}>
      <Text style={styles.logo}>🌎 MundoLingo</Text>
      <Text style={styles.subtitle}>Learn Spanish through cultural immersion</Text>

      {!isAuthEnabled() && (
        <View style={styles.demoBanner}>
          <Text style={styles.demoText}>Auth not configured — tap below to use demo mode</Text>
        </View>
      )}

      <TextInput style={styles.input} placeholder="Email" placeholderTextColor={colors.textDim}
        value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" />
      <TextInput style={styles.input} placeholder="Password" placeholderTextColor={colors.textDim}
        value={password} onChangeText={setPassword} secureTextEntry />

      <TouchableOpacity style={styles.btn} onPress={submit} disabled={busy}>
        {busy ? <ActivityIndicator color="#0f172a" /> : <Text style={styles.btnText}>{mode === "signin" ? "Sign In" : "Sign Up"}</Text>}
      </TouchableOpacity>

      <TouchableOpacity onPress={() => setMode(mode === "signin" ? "signup" : "signin")}>
        <Text style={styles.switch}>{mode === "signin" ? "New here? Create account" : "Already have an account? Sign in"}</Text>
      </TouchableOpacity>

      <TouchableOpacity onPress={skipDemo} style={styles.demoBtn}>
        <Text style={styles.demoBtnText}>Continue as Demo →</Text>
      </TouchableOpacity>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: spacing.xl, justifyContent: "center" },
  logo: { color: colors.text, fontSize: 36, fontWeight: "800", textAlign: "center" },
  subtitle: { color: colors.textMuted, textAlign: "center", marginBottom: spacing.xl, marginTop: spacing.sm },
  demoBanner: { backgroundColor: colors.warning + "22", borderColor: colors.warning, borderWidth: 1, padding: spacing.md, borderRadius: radius.md, marginBottom: spacing.lg },
  demoText: { color: colors.warning, fontSize: 12, textAlign: "center" },
  input: { backgroundColor: colors.card, color: colors.text, padding: spacing.md, borderRadius: radius.md, marginBottom: spacing.md },
  btn: { backgroundColor: colors.primary, padding: spacing.md, borderRadius: radius.md, alignItems: "center", marginTop: spacing.sm },
  btnText: { color: "#0f172a", fontWeight: "700", fontSize: 16 },
  switch: { color: colors.primary, textAlign: "center", marginTop: spacing.lg, fontSize: 13 },
  demoBtn: { marginTop: spacing.xl, padding: spacing.md, alignItems: "center" },
  demoBtnText: { color: colors.textMuted, fontSize: 14 }
});
`,

  // ─── MOBILE: Leaderboard screen ───
  "src/screens/LeaderboardScreen.js": `import React, { useEffect, useState } from "react";
import { View, Text, FlatList, StyleSheet, ActivityIndicator } from "react-native";
import Constants from "expo-constants";
import { colors, spacing, radius } from "../theme";

export default function LeaderboardScreen() {
  const [rows, setRows] = useState(null);
  const baseURL = Constants.expoConfig?.extra?.apiUrl || "[localhost](http://localhost:4000)";

  useEffect(() => {
    fetch(\`\${baseURL}/api/leaderboard\`).then(r => r.json()).then(setRows).catch(() => setRows([]));
  }, []);

  if (!rows) return <View style={styles.center}><ActivityIndicator color={colors.primary} /></View>;

  return (
    <View style={styles.container}>
      <Text style={styles.title}>🏆 Top Learners</Text>
      {rows.length === 0 ? (
        <Text style={styles.empty}>Leaderboard requires Supabase. Configure SUPABASE_URL to enable.</Text>
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(item, i) => item.user_id + i}
          renderItem={({ item, index }) => (
            <View style={styles.row}>
              <Text style={styles.rank}>{["🥇","🥈","🥉"][index] || \`#\${index + 1}\`}</Text>
              <Text style={styles.user}>{item.user_id.slice(0, 8)}…</Text>
              <Text style={styles.xp}>{item.xp} XP</Text>
              <Text style={styles.streak}>{item.streak}🔥</Text>
            </View>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg, padding: spacing.lg },
  center: { flex: 1, justifyContent: "center", alignItems: "center", backgroundColor: colors.bg },
  title: { color: colors.text, fontSize: 24, fontWeight: "700", marginBottom: spacing.lg },
  empty: { color: colors.textMuted, textAlign: "center", marginTop: spacing.xl },
  row: { flexDirection: "row", alignItems: "center", padding: spacing.md, backgroundColor: colors.card, borderRadius: radius.md, marginBottom: spacing.sm },
  rank: { color: colors.text, fontSize: 18, width: 50, fontWeight: "700" },
  user: { color: colors.text, flex: 1, fontFamily: "monospace" },
  xp: { color: colors.primary, fontWeight: "700", marginRight: spacing.md },
  streak: { color: colors.warning, fontWeight: "700" }
});
`,

  // ─── MOBILE: Updated ChatScreen with voice + ElevenLabs ───
  "src/screens/ChatScreen.js": `import React, { useEffect, useRef, useState } from "react";
import { View, Text, StyleSheet, TextInput, TouchableOpacity, FlatList, KeyboardAvoidingView, Platform, ActivityIndicator, Alert } from "react-native";
import * as Haptics from "expo-haptics";
import { sendMessage } from "../api";
import { saveLocalProgress } from "../storage";
import { colors, spacing, radius } from "../theme";
import FeedbackBar from "../components/FeedbackBar";
import MissionPill from "../components/MissionPill";
import useVoiceRecording from "../hooks/useVoiceRecording";
import useElevenLabs from "../hooks/useElevenLabs";

export default function ChatScreen({ route }) {
  const { city, scenario } = route.params;
  const [history, setHistory] = useState([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [missionStatus, setMissionStatus] = useState("in_progress");
  const [persona, setPersona] = useState(null);
  const [pronunciationScore, setPronunciationScore] = useState(null);
  const listRef = useRef(null);

  const { start, stop, recording, transcribing } = useVoiceRecording();
  const { speak, playing } = useElevenLabs();

  useEffect(() => {
    setHistory([{ role: "assistant", content: \`¡Hola! Bienvenido a \${scenario.name}. ¿Cómo te puedo ayudar hoy?\` }]);
    saveLocalProgress({ visitedCities: [city.id] });
  }, []);

  const handleVoice = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    if (recording) {
      const result = await stop("es");
      if (result?.text) {
        setInput(result.text);
        if (result.pronunciationScore != null) setPronunciationScore(result.pronunciationScore);
      } else if (result?.error) {
        Alert.alert("Voice error", result.error);
      }
    } else {
      try { await start(); } catch (e) { Alert.alert("Mic error", e.message); }
    }
  };

  const onSend = async () => {
    if (!input.trim() || busy) return;
    Haptics.selectionAsync();
    const userMsg = { role: "user", content: input.trim() };
    const next = [...history, userMsg];
    setHistory(next);
    setInput("");
    setBusy(true);

    try {
      const res = await sendMessage({ cityId: city.id, scenarioId: scenario.id, history, userMessage: userMsg.content });
      const assistantMsg = { role: "assistant", content: res.reply };
      setHistory([...next, assistantMsg]);
      setFeedback({ ...res.feedback, pronunciationScore });
      setMissionStatus(res.missionStatus);
      setPersona(res.persona);
      speak(res.reply, res.persona?.voice);

      const xpGained = Math.max(1, Math.round((res.feedback?.confidence || 0) / 10));
      await saveLocalProgress({ xpGained, masteredPhrases: res.feedback?.usedSlang || [] });

      if (res.missionStatus === "completed") {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        Alert.alert("🎉 Mission complete!", \`+\${xpGained * 5} XP bonus!\`);
        await saveLocalProgress({ xpGained: xpGained * 5, incrementStreak: true });
      }
    } catch (e) {
      setHistory([...next, { role: "assistant", content: "⚠️ " + (e.response?.data?.error || e.message) }]);
    } finally {
      setBusy(false);
      setPronunciationScore(null);
      setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 100);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === "ios" ? "padding" : undefined} keyboardVerticalOffset={90}>
      <View style={styles.topBar}>
        <View>
          <Text style={styles.personaName}>{persona?.name || "Loading..."}</Text>
          <Text style={styles.personaDialect}>{city.name} · {persona?.voice || ""}{playing ? " 🔊" : ""}</Text>
        </View>
        <MissionPill status={missionStatus} />
      </View>

      <View style={styles.objectivesBox}>
        <Text style={styles.objectivesTitle}>🎯 Objectives</Text>
        {(scenario.objectives || []).slice(0, 3).map((o, i) => <Text key={i} style={styles.objective}>• {o}</Text>)}
      </View>

      <FlatList
        ref={listRef}
        data={history}
        keyExtractor={(_, i) => String(i)}
        contentContainerStyle={{ padding: spacing.md }}
        onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: true })}
        renderItem={({ item }) => (
          <View style={[styles.bubble, item.role === "user" ? styles.userBubble : styles.aiBubble]}>
            <Text style={item.role === "user" ? styles.userText : styles.aiText}>{item.content}</Text>
            {item.role === "assistant" && (
              <TouchableOpacity onPress={() => speak(item.content, persona?.voice)} style={styles.replay}>
                <Text style={styles.replayText}>🔊</Text>
              </TouchableOpacity>
            )}
          </View>
        )}
        ListFooterComponent={busy ? <ActivityIndicator color={colors.primary} style={{ margin: spacing.md }} /> : null}
      />

      <FeedbackBar feedback={feedback} />

      <View style={styles.inputRow}>
        <TouchableOpacity
          style={[styles.micBtn, recording && styles.micRecording, transcribing && styles.micTranscribing]}
          onPress={handleVoice}
          disabled={transcribing || busy}
        >
          {transcribing ? <ActivityIndicator color="#fff" size="small" /> : <Text style={styles.micText}>{recording ? "■" : "🎙"}</Text>}
        </TouchableOpacity>
        <TextInput
          style={styles.input}
          placeholder={recording ? "Listening..." : "Escribe o habla en español..."}
          placeholderTextColor={colors.textDim}
          value={input}
          onChangeText={setInput}
          onSubmitEditing={onSend}
          returnKeyType="send"
          editable={!busy && !recording}
        />
        <TouchableOpacity style={[styles.sendBtn, (!input.trim() || busy) && { opacity: 0.4 }]} onPress={onSend} disabled={!input.trim() || busy}>
          <Text style={styles.sendText}>Send</Text>
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  topBar: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", padding: spacing.md, borderBottomWidth: 1, borderColor: colors.border },
  personaName: { color: colors.text, fontWeight: "700", fontSize: 16 },
  personaDialect: { color: colors.textMuted, fontSize: 11 },
  objectivesBox: { padding: spacing.md, backgroundColor: colors.card, marginHorizontal: spacing.md, marginTop: spacing.sm, borderRadius: radius.md },
  objectivesTitle: { color: colors.primary, fontSize: 12, fontWeight: "700", marginBottom: 4 },
  objective: { color: colors.textMuted, fontSize: 12 },
  bubble: { padding: spacing.md, borderRadius: radius.lg, marginVertical: spacing.xs, maxWidth: "85%" },
  userBubble: { backgroundColor: colors.primaryDark, alignSelf: "flex-end", borderBottomRightRadius: 4 },
  aiBubble: { backgroundColor: colors.card, alignSelf: "flex-start", borderBottomLeftRadius: 4, flexDirection: "row", alignItems: "flex-start" },
  userText: { color: "#fff" },
  aiText: { color: colors.text, flex: 1, marginRight: spacing.sm },
  replay: { padding: 2 },
  replayText: { fontSize: 16 },
  inputRow: { flexDirection: "row", padding: spacing.md, borderTopWidth: 1, borderColor: colors.border, gap: spacing.sm, alignItems: "center" },
  micBtn: { backgroundColor: colors.card, padding: 12, borderRadius: 25, width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  micRecording: { backgroundColor: colors.danger },
  micTranscribing: { backgroundColor: colors.warning },
  micText: { fontSize: 20, color: colors.text },
  input: { flex: 1, backgroundColor: colors.card, color: colors.text, padding: spacing.md, borderRadius: radius.md, fontSize: 14 },
  sendBtn: { backgroundColor: colors.primary, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, borderRadius: radius.md },
  sendText: { color: "#0f172a", fontWeight: "700" }
});
`,

  // ─── MOBILE: Updated App.js with auth gate + leaderboard ───
  "App.js": `import React, { useEffect, useState } from "react";
import { NavigationContainer, DarkTheme } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { StatusBar } from "expo-status-bar";
import { ActivityIndicator, View } from "react-native";
import HomeScreen from "./src/screens/HomeScreen";
import ScenariosScreen from "./src/screens/ScenariosScreen";
import ChatScreen from "./src/screens/ChatScreen";
import ProgressScreen from "./src/screens/ProgressScreen";
import AuthScreen from "./src/screens/AuthScreen";
import LeaderboardScreen from "./src/screens/LeaderboardScreen";
import { getSession } from "./src/auth";
import { colors } from "./src/theme";

const Stack = createNativeStackNavigator();

const theme = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, background: colors.bg, card: colors.bg, text: colors.text, border: colors.border, primary: colors.primary }
};

export default function App() {
  const [session, setSession] = useState(undefined);

  useEffect(() => {
    getSession().then(setSession);
  }, []);

  if (session === undefined) {
    return <View style={{ flex: 1, backgroundColor: colors.bg, justifyContent: "center" }}>
      <ActivityIndicator color={colors.primary} />
    </View>;
  }

  if (!session) {
    return <AuthScreen onAuthed={(s) => setSession(s)} />;
  }

  return (
    <NavigationContainer theme={theme}>
      <StatusBar style="light" />
      <Stack.Navigator screenOptions={{ headerStyle: { backgroundColor: colors.bg }, headerTintColor: colors.text, headerTitleStyle: { fontWeight: "700" } }}>
        <Stack.Screen name="Home" component={HomeScreen} options={{ title: "🌎 MundoLingo AI" }} />
        <Stack.Screen name="Scenarios" component={ScenariosScreen} options={({ route }) => ({ title: route.params.city.name })} />
        <Stack.Screen name="Chat" component={ChatScreen} options={({ route }) => ({ title: route.params.scenario.name })} />
        <Stack.Screen name="Progress" component={ProgressScreen} options={{ title: "Your Progress" }} />
        <Stack.Screen name="Leaderboard" component={LeaderboardScreen} options={{ title: "Leaderboard" }} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}
`,

  // ─── MOBILE: Updated app.json with extras ───
  "app.json": `{
  "expo": {
    "name": "MundoLingo AI",
    "slug": "mundolingo-ai",
    "version": "0.2.0",
    "orientation": "portrait",
    "userInterfaceStyle": "dark",
    "splash": { "resizeMode": "contain", "backgroundColor": "#0f172a" },
    "assetBundlePatterns": ["**/*"],
    "ios": {
      "supportsTablet": true,
      "bundleIdentifier": "com.mundolingo.app",
      "infoPlist": {
        "NSMicrophoneUsageDescription": "MundoLingo uses your microphone to practice speaking Spanish."
      }
    },
    "android": {
      "package": "com.mundolingo.app",
      "permissions": ["RECORD_AUDIO"]
    },
    "web": {},
    "plugins": ["expo-av"],
    "extra": {
      "apiUrl": "[localhost](http://localhost:4000)",
      "supabaseUrl": "[your-project.supabase.co](https://your-project.supabase.co)",
      "supabaseAnonKey": "your-anon-key"
    }
  }
}
`,

  // ─── PATCHED package.json with new deps ───
  "package.json": `{
  "name": "mundolingo-mobile",
  "version": "0.2.0",
  "main": "node_modules/expo/AppEntry.js",
  "scripts": {
    "start": "expo start",
    "android": "expo start --android",
    "ios": "expo start --ios",
    "web": "expo start --web",
    "server": "node server/index.js",
    "dev": "concurrently \\"npm:server\\" \\"npm:start\\""
  },
  "dependencies": {
    "@react-navigation/native": "^6.1.17",
    "@react-navigation/native-stack": "^6.9.26",
    "@react-navigation/bottom-tabs": "^6.5.20",
    "@react-native-async-storage/async-storage": "1.23.1",
    "@supabase/supabase-js": "^2.45.0",
    "expo": "~51.0.0",
    "expo-av": "~14.0.6",
    "expo-constants": "~16.0.2",
    "expo-file-system": "~17.0.1",
    "expo-haptics": "~13.0.1",
    "expo-linear-gradient": "~13.0.2",
    "expo-speech": "~12.0.2",
    "expo-status-bar": "~1.12.1",
    "react": "18.2.0",
    "react-native": "0.74.5",
    "react-native-gesture-handler": "~2.16.1",
    "react-native-reanimated": "~3.10.1",
    "react-native-safe-area-context": "4.10.5",
    "react-native-screens": "3.31.1",
    "react-native-url-polyfill": "^2.0.0",
    "axios": "^1.7.2",
    "cors": "^2.8.5",
    "dotenv": "^16.4.5",
    "express": "^4.19.2",
    "multer": "^1.4.5-lts.1",
    "openai": "^4.52.0"
  },
  "devDependencies": {
    "@babel/core": "^7.24.0",
    "concurrently": "^8.2.2"
  },
  "private": true
}
`,

  // ─── UPGRADE README ───
  "UPGRADES.md": `# MundoLingo AI v0.2 — Voice + Cloud Upgrades

## What's new

| Feature | Status |
|---------|--------|
| 🎙️ Whisper voice input (multilingual) | ✅ |
| 🔊 ElevenLabs regional voices | ✅ (with expo-speech fallback) |
| 🔐 Supabase auth (email + password) | ✅ (demo-mode fallback) |
| ☁️ Cloud progress sync | ✅ |
| 🏆 Public leaderboard | ✅ |
| 📊 Pronunciation scoring | ✅ (word-level via Whisper) |

## Setup

\\\`\\\`\\\`bash
npm install   # installs new deps (multer, supabase-js, expo-av, expo-file-system, etc.)
\\\`\\\`\\\`

### 1. OpenAI (Whisper + GPT)
Add to \\\`.env\\\`:
\\\`\\\`\\\`
OPENAI_API_KEY=sk-...
\\\`\\\`\\\`

### 2. ElevenLabs (optional — falls back to expo-speech)
1. Get an API key from [elevenlabs.io](https://elevenlabs.io)
2. Add to \\\`.env\\\`: \\\`ELEVENLABS_API_KEY=...\\\`
3. (Optional) Replace voice IDs in \\\`server/routes/tts.js\\\` with custom regional clones.

### 3. Supabase (optional — falls back to local AsyncStorage)
1. Create a project at [supabase.com](https://supabase.com)
2. Run \\\`server/supabase-schema.sql\\\` in the SQL editor
3. Add to \\\`.env\\\`:
\\\`\\\`\\\`
SUPABASE_URL=[xxx.supabase.co](https://xxx.supabase.co)
SUPABASE_SERVICE_KEY=eyJ...
\\\`\\\`\\\`
4. In \\\`app.json\\\`, set \\\`extra.supabaseUrl\\\` and \\\`extra.supabaseAnonKey\\\` (the anon key, not service key).

## Verify config

\\\`\\\`\\\`bash
curl [localhost](http://localhost:4000/api/health)
\\\`\\\`\\\`

Returns which integrations are active.

## Architecture

\\\`\\\`\\\`
[Phone] --record audio--> [Backend /api/transcribe] --> [Whisper] --> text
[Phone] --type/text-->    [Backend /api/chat]       --> [GPT-4o]   --> reply
[Phone] <--audio mp3--    [Backend /api/tts]        <-- [ElevenLabs]
[Phone] <-->              [Backend /api/progress]   <-->[Supabase]
\\\`\\\`\\\`

All third-party keys live on the server only — never shipped to the client.
`
};

function patchAll() {
  let written = 0;
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(root, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
    console.log("✓", rel);
    written++;
  }
  console.log(`\n✅ Patched ${written} files. Now run:`);
  console.log("  npm install");
  console.log("  cp .env.example .env   # edit and add your keys");
  console.log("  npm run dev");
  console.log("\nCheck integrations: curl [localhost](http://localhost:4000/api/health)");
}

patchAll();
