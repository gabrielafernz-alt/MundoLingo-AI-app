// scaffold-mobile.js — run: node scaffold-mobile.js
const fs = require("fs");
const path = require("path");

const root = path.join(process.cwd(), "mundolingo-mobile");

const files = {
  "package.json": `{
  "name": "mundolingo-mobile",
  "version": "0.1.0",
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
    "expo": "~51.0.0",
    "expo-constants": "~16.0.2",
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
    "axios": "^1.7.2",
    "cors": "^2.8.5",
    "dotenv": "^16.4.5",
    "express": "^4.19.2",
    "openai": "^4.52.0"
  },
  "devDependencies": {
    "@babel/core": "^7.24.0",
    "concurrently": "^8.2.2"
  },
  "private": true
}
`,

  "app.json": `{
  "expo": {
    "name": "MundoLingo AI",
    "slug": "mundolingo-ai",
    "version": "0.1.0",
    "orientation": "portrait",
    "userInterfaceStyle": "dark",
    "splash": { "resizeMode": "contain", "backgroundColor": "#0f172a" },
    "assetBundlePatterns": ["**/*"],
    "ios": {
      "supportsTablet": true,
      "bundleIdentifier": "com.mundolingo.app"
    },
    "android": {
      "package": "com.mundolingo.app",
      "permissions": ["RECORD_AUDIO"]
    },
    "web": {},
    "extra": { "apiUrl": "[localhost](http://localhost:4000)" }
  }
}
`,

  "babel.config.js": `module.exports = function (api) {
  api.cache(true);
  return {
    presets: ["babel-preset-expo"],
    plugins: ["react-native-reanimated/plugin"]
  };
};
`,

  ".env.example": `OPENAI_API_KEY=sk-replace-me
PORT=4000
MODEL=gpt-4o-mini
`,

  ".gitignore": `node_modules
.env
.expo
dist
web-build
.DS_Store
*.log
`,

  "README.md": `# MundoLingo AI — Mobile

AI-powered immersive Spanish learning. React Native + Expo + Node backend.

## Quick start

\\\`\\\`\\\`bash
npm install
cp .env.example .env   # add OPENAI_API_KEY (optional — demo mode works without)

# Terminal 1 — backend
npm run server

# Terminal 2 — mobile app
npm start
\\\`\\\`\\\`

Then:
- Install **Expo Go** on your phone, scan the QR code
- Or press \\\`i\\\` (iOS sim), \\\`a\\\` (Android emulator), \\\`w\\\` (web)

## Physical device note
Edit \\\`app.json\\\` → \\\`expo.extra.apiUrl\\\` to your computer's LAN IP (e.g. \\\`[192.168.1.42](http://192.168.1.42:4000\\\)`) so your phone can reach the backend.

## Features
- 4 cities with regional AI personas (Paisa, Oaxaqueño, Madrileño, Porteño)
- Voice playback in regional accents (expo-speech)
- Adaptive feedback: confidence, slang detection, grammar
- XP, streaks, mastered phrases (AsyncStorage)
- Mission objectives per scenario
- Demo mode (no API key needed)
`,

  // ─── BACKEND ───
  "server/index.js": `const express = require("express");
const cors = require("cors");
require("dotenv").config();
const fs = require("fs");
const path = require("path");
const { chatCompletion } = require("./lib/openai");
const { scoreUtterance } = require("./lib/feedback");

const app = express();
app.use(cors());
app.use(express.json({ limit: "1mb" }));

const cities = JSON.parse(fs.readFileSync(path.join(__dirname, "data/cities.json"), "utf8"));
const personas = JSON.parse(fs.readFileSync(path.join(__dirname, "data/personas.json"), "utf8"));
const PROGRESS = path.join(__dirname, "data/progress.json");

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

app.get("/api/progress", (_req, res) => {
  res.json(JSON.parse(fs.readFileSync(PROGRESS, "utf8")));
});

app.post("/api/progress", (req, res) => {
  const current = JSON.parse(fs.readFileSync(PROGRESS, "utf8"));
  const u = req.body;
  const merged = {
    ...current, ...u,
    masteredPhrases: [...new Set([...(current.masteredPhrases || []), ...(u.masteredPhrases || [])])],
    weakSpots: [...new Set([...(current.weakSpots || []), ...(u.weakSpots || [])])],
    streak: (current.streak || 0) + (u.incrementStreak ? 1 : 0),
    xp: (current.xp || 0) + (u.xpGained || 0),
    updatedAt: new Date().toISOString()
  };
  fs.writeFileSync(PROGRESS, JSON.stringify(merged, null, 2));
  res.json(merged);
});

const PORT = process.env.PORT || 4000;
app.listen(PORT, "0.0.0.0", () => console.log(\`MundoLingo API on :\${PORT} (LAN-accessible)\`));
`,

  "server/lib/openai.js": `const OpenAI = require("openai").default || require("openai");
const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

async function chatCompletion(messages) {
  if (!process.env.OPENAI_API_KEY || process.env.OPENAI_API_KEY.includes("replace-me")) {
    const last = messages[messages.length - 1]?.content || "";
    const demos = [
      \`¡Ey parcero! (demo) Dijiste: "\${last}". ¿Querés un tinto bien bacano?\`,
      \`¡Órale mijo! (demo) Me contaste: "\${last}". Cuéntame más, ándele.\`,
      \`Vale tío (demo), me dices "\${last}". ¿Y qué tapas quieres, guay?\`,
      \`Che boludo (demo), me dijiste "\${last}". Posta, contame más.\`
    ];
    return demos[Math.floor(Math.random() * demos.length)] + "\\n<<MISSION_STATUS:in_progress>>";
  }
  const completion = await client.chat.completions.create({
    model: process.env.MODEL || "gpt-4o-mini", messages, temperature: 0.8
  });
  return completion.choices[0].message.content;
}
module.exports = { chatCompletion };
`,

  "server/lib/feedback.js": `function scoreUtterance(text = "", persona = {}) {
  const tokens = text.trim().split(/\\s+/).filter(Boolean);
  const wordCount = tokens.length;
  const slangTerms = (persona.slang || []).map(s => s.term.toLowerCase());
  const usedSlang = tokens.filter(t => slangTerms.includes(t.toLowerCase().replace(/[.,!?¿¡]/g, "")));
  const issues = [];
  if (/\\bestoy\\s+\\w+ando\\s+\\w+ando\\b/i.test(text)) issues.push({ note: "Doble gerundio detectado." });
  if (/\\bmuy\\s+mucho\\b/i.test(text)) issues.push({ note: "Usa 'muchísimo' en lugar de 'muy mucho'." });
  if (wordCount < 3 && text.length > 0) issues.push({ note: "Intenta frases más completas." });
  const confidence = Math.min(100, Math.round(40 + wordCount * 4 + usedSlang.length * 10 - issues.length * 8));
  return {
    wordCount, usedSlang, issues,
    confidence: Math.max(10, confidence),
    suggestions: issues.length === 0 ? ["¡Buen trabajo! Sigue así."] : issues.map(i => i.note)
  };
}
module.exports = { scoreUtterance };
`,

  "server/data/cities.json": JSON.stringify([
    { id: "medellin", name: "Medellín", country: "Colombia", emoji: "☕", tagline: "Paisa warmth and the art of negotiation.", color: "#22c55e",
      scenarios: [
        { id: "marketplace", name: "Plaza Minorista", emoji: "🛒", summary: "Negotiate coffee prices." },
        { id: "cafe", name: "Café del Centro", emoji: "☕", summary: "Order a tinto and chat about fútbol." }
      ] },
    { id: "oaxaca", name: "Oaxaca", country: "México", emoji: "💀", tagline: "Mezcal, mole, and Día de los Muertos.", color: "#f97316",
      scenarios: [
        { id: "muertos", name: "Día de los Muertos", emoji: "🕯️", summary: "Help build an ofrenda." },
        { id: "market", name: "Mercado 20 de Noviembre", emoji: "🌶️", summary: "Learn food vocabulary." }
      ] },
    { id: "madrid", name: "Madrid", country: "España", emoji: "🍷", tagline: "Tapas, sarcasm, and Castellano.", color: "#ef4444",
      scenarios: [
        { id: "tapas", name: "Bar de Tapas", emoji: "🍤", summary: "Order from a sarcastic bartender." },
        { id: "metro", name: "Metro", emoji: "🚇", summary: "Ask for directions in rush hour." }
      ] },
    { id: "buenosaires", name: "Buenos Aires", country: "Argentina", emoji: "🥩", tagline: "Voseo, tango, and parrilla philosophy.", color: "#3b82f6",
      scenarios: [
        { id: "parrilla", name: "Parrilla porteña", emoji: "🥩", summary: "Order asado and discuss life." },
        { id: "tango", name: "Milonga", emoji: "💃", summary: "Learn tango etiquette and Lunfardo." }
      ] }
  ], null, 2),

  "server/data/personas.json": JSON.stringify({
    medellin: {
      name: "Don Hernán", voice: "es-CO",
      systemPrompt: "Eres Don Hernán, vendedor paisa de café en Medellín. Hablas con acento paisa, usas 'vos', eres cálido, hablador y orgulloso de tu café.",
      slang: [{ term: "parcero" }, { term: "bacano" }, { term: "chévere" }, { term: "pues" }, { term: "tinto" }],
      scenarios: {
        marketplace: { name: "Negociar en la Plaza", setting: "Un puesto de café.",
          objectives: ["Saludar usando 'vos'", "Preguntar el precio", "Negociar un descuento", "Cerrar la compra"] },
        cafe: { name: "Café del Centro", setting: "Una cafetería tradicional.",
          objectives: ["Pedir un tinto", "Preguntar sobre fútbol", "Despedirse"] }
      }
    },
    oaxaca: {
      name: "Doña Lupita", voice: "es-MX",
      systemPrompt: "Eres Doña Lupita, abuela oaxaqueña durante Día de los Muertos. Cariñosa, hospitalaria. Usas 'mijo/mija'.",
      slang: [{ term: "mijo" }, { term: "órale" }, { term: "ándele" }, { term: "chamaco" }],
      scenarios: {
        muertos: { name: "Construir la ofrenda", setting: "Casa con cempasúchil.",
          objectives: ["Saludar respetuosamente", "Preguntar sobre la ofrenda", "Aprender 3 elementos", "Agradecer"] },
        market: { name: "Mercado 20 de Noviembre", setting: "Mercado de mole.",
          objectives: ["Pedir probar mole", "Preguntar ingredientes", "Comprar tlayudas"] }
      }
    },
    madrid: {
      name: "Paco", voice: "es-ES",
      systemPrompt: "Eres Paco, camarero madrileño en La Latina. Sarcástico pero cariñoso, acento castellano, usas 'tío/tía'.",
      slang: [{ term: "tío" }, { term: "guay" }, { term: "vale" }, { term: "currar" }, { term: "flipar" }],
      scenarios: {
        tapas: { name: "Pedir tapas", setting: "Un bar ruidoso.",
          objectives: ["Saludar al camarero", "Pedir caña y tapas", "Aguantar una broma", "Pedir la cuenta"] },
        metro: { name: "Metro hora punta", setting: "Estación Sol.",
          objectives: ["Cómo llegar a Atocha", "Confirmar transbordos", "Agradecer"] }
      }
    },
    buenosaires: {
      name: "Martín", voice: "es-AR",
      systemPrompt: "Sos Martín, parrillero porteño en Palermo. Voseo rioplatense, Lunfardo, filosófico, te gusta el tango.",
      slang: [{ term: "che" }, { term: "boludo" }, { term: "quilombo" }, { term: "laburar" }, { term: "posta" }],
      scenarios: {
        parrilla: { name: "Pedir asado", setting: "Parrilla humeante.",
          objectives: ["Saludar con voseo", "Pedir un corte", "Preguntar el punto", "Hablar de fútbol"] },
        tango: { name: "Milonga en San Telmo", setting: "Una milonga.",
          objectives: ["Aprender el cabeceo", "Invitar respetuosamente", "Conversar entre tandas"] }
      }
    }
  }, null, 2),

  "server/data/progress.json": JSON.stringify({
    userId: "demo", xp: 0, streak: 0, masteredPhrases: [], weakSpots: [], visitedCities: [], updatedAt: null
  }, null, 2),

  // ─── MOBILE APP ───
  "App.js": `import React from "react";
import { NavigationContainer, DarkTheme } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { StatusBar } from "expo-status-bar";
import HomeScreen from "./src/screens/HomeScreen";
import ScenariosScreen from "./src/screens/ScenariosScreen";
import ChatScreen from "./src/screens/ChatScreen";
import ProgressScreen from "./src/screens/ProgressScreen";

const Stack = createNativeStackNavigator();

const theme = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, background: "#0f172a", card: "#0f172a", text: "#f1f5f9", border: "#1e293b", primary: "#22d3ee" }
};

export default function App() {
  return (
    <NavigationContainer theme={theme}>
      <StatusBar style="light" />
      <Stack.Navigator screenOptions={{ headerStyle: { backgroundColor: "#0f172a" }, headerTintColor: "#f1f5f9", headerTitleStyle: { fontWeight: "700" } }}>
        <Stack.Screen name="Home" component={HomeScreen} options={{ title: "🌎 MundoLingo AI" }} />
        <Stack.Screen name="Scenarios" component={ScenariosScreen} options={({ route }) => ({ title: route.params.city.name })} />
        <Stack.Screen name="Chat" component={ChatScreen} options={({ route }) => ({ title: route.params.scenario.name })} />
        <Stack.Screen name="Progress" component={ProgressScreen} options={{ title: "Your Progress" }} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}
`,

  "src/api.js": `import axios from "axios";
import Constants from "expo-constants";

const baseURL = Constants.expoConfig?.extra?.apiUrl || "[localhost](http://localhost:4000)";
const api = axios.create({ baseURL, timeout: 30000 });

export const fetchCities = () => api.get("/api/cities").then(r => r.data);
export const sendMessage = (payload) => api.post("/api/chat", payload).then(r => r.data);
export const fetchProgress = () => api.get("/api/progress").then(r => r.data);
export const updateProgress = (data) => api.post("/api/progress", data).then(r => r.data);

export default api;
`,

  "src/theme.js": `export const colors = {
  bg: "#0f172a",
  card: "#1e293b",
  cardLight: "#334155",
  text: "#f1f5f9",
  textMuted: "#94a3b8",
  textDim: "#64748b",
  primary: "#22d3ee",
  primaryDark: "#0891b2",
  accent: "#a78bfa",
  success: "#22c55e",
  warning: "#f59e0b",
  danger: "#ef4444",
  border: "#334155"
};

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 };
export const radius = { sm: 6, md: 12, lg: 16, xl: 24 };
`,

  "src/storage.js": `import AsyncStorage from "@react-native-async-storage/async-storage";

const KEY = "mundolingo:progress";

export async function getLocalProgress() {
  try {
    const v = await AsyncStorage.getItem(KEY);
    return v ? JSON.parse(v) : { xp: 0, streak: 0, masteredPhrases: [], visitedCities: [] };
  } catch { return { xp: 0, streak: 0, masteredPhrases: [], visitedCities: [] }; }
}

export async function saveLocalProgress(data) {
  const current = await getLocalProgress();
  const merged = {
    ...current, ...data,
    masteredPhrases: [...new Set([...(current.masteredPhrases || []), ...(data.masteredPhrases || [])])],
    visitedCities: [...new Set([...(current.visitedCities || []), ...(data.visitedCities || [])])],
    xp: (current.xp || 0) + (data.xpGained || 0),
    streak: (current.streak || 0) + (data.incrementStreak ? 1 : 0)
  };
  await AsyncStorage.setItem(KEY, JSON.stringify(merged));
  return merged;
}
`,

  "src/screens/HomeScreen.js": `import React, { useEffect, useState } from "react";
import { View, Text, StyleSheet, FlatList, TouchableOpacity, ActivityIndicator } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import * as Haptics from "expo-haptics";
import { fetchCities } from "../api";
import { colors, spacing, radius } from "../theme";
import { getLocalProgress } from "../storage";

export default function HomeScreen({ navigation }) {
  const [cities, setCities] = useState([]);
  const [progress, setProgress] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchCities().then(setCities).catch(() => setCities([])).finally(() => setLoading(false));
    const unsub = navigation.addListener("focus", () => getLocalProgress().then(setProgress));
    return unsub;
  }, [navigation]);

  const openCity = (city) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    navigation.navigate("Scenarios", { city });
  };

  if (loading) return <View style={styles.center}><ActivityIndicator color={colors.primary} /></View>;

  return (
    <View style={styles.container}>
      <TouchableOpacity style={styles.statsBar} onPress={() => navigation.navigate("Progress")}>
        <View style={styles.stat}><Text style={styles.statValue}>{progress?.xp || 0}</Text><Text style={styles.statLabel}>XP</Text></View>
        <View style={styles.stat}><Text style={styles.statValue}>{progress?.streak || 0}🔥</Text><Text style={styles.statLabel}>Streak</Text></View>
        <View style={styles.stat}><Text style={styles.statValue}>{progress?.masteredPhrases?.length || 0}</Text><Text style={styles.statLabel}>Phrases</Text></View>
      </TouchableOpacity>

      <Text style={styles.heading}>Pick a city</Text>
      <Text style={styles.subheading}>Travel, talk, learn Spanish through culture</Text>

      <FlatList
        data={cities}
        keyExtractor={(c) => c.id}
        contentContainerStyle={{ paddingBottom: spacing.xl }}
        renderItem={({ item }) => (
          <TouchableOpacity onPress={() => openCity(item)} activeOpacity={0.85}>
            <LinearGradient colors={[item.color + "33", item.color + "11"]} style={[styles.cityCard, { borderColor: item.color + "55" }]}>
              <Text style={styles.cityEmoji}>{item.emoji}</Text>
              <View style={{ flex: 1 }}>
                <Text style={styles.cityName}>{item.name}</Text>
                <Text style={styles.cityCountry}>{item.country}</Text>
                <Text style={styles.cityTagline}>{item.tagline}</Text>
              </View>
              <Text style={[styles.arrow, { color: item.color }]}>→</Text>
            </LinearGradient>
          </TouchableOpacity>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg, padding: spacing.lg },
  center: { flex: 1, justifyContent: "center", alignItems: "center", backgroundColor: colors.bg },
  statsBar: { flexDirection: "row", backgroundColor: colors.card, borderRadius: radius.lg, padding: spacing.md, marginBottom: spacing.lg, justifyContent: "space-around" },
  stat: { alignItems: "center" },
  statValue: { color: colors.text, fontSize: 18, fontWeight: "700" },
  statLabel: { color: colors.textMuted, fontSize: 11, marginTop: 2 },
  heading: { color: colors.text, fontSize: 24, fontWeight: "700" },
  subheading: { color: colors.textMuted, fontSize: 13, marginBottom: spacing.lg },
  cityCard: { flexDirection: "row", alignItems: "center", padding: spacing.lg, borderRadius: radius.lg, marginBottom: spacing.md, borderWidth: 1 },
  cityEmoji: { fontSize: 36, marginRight: spacing.md },
  cityName: { color: colors.text, fontSize: 18, fontWeight: "700" },
  cityCountry: { color: colors.textMuted, fontSize: 12, marginBottom: 4 },
  cityTagline: { color: colors.textDim, fontSize: 12 },
  arrow: { fontSize: 24, fontWeight: "700", marginLeft: spacing.sm }
});
`,

  "src/screens/ScenariosScreen.js": `import React from "react";
import { View, Text, StyleSheet, FlatList, TouchableOpacity } from "react-native";
import * as Haptics from "expo-haptics";
import { colors, spacing, radius } from "../theme";

export default function ScenariosScreen({ route, navigation }) {
  const { city } = route.params;

  return (
    <View style={styles.container}>
      <View style={[styles.header, { borderColor: city.color + "55" }]}>
        <Text style={styles.emoji}>{city.emoji}</Text>
        <Text style={styles.tagline}>{city.tagline}</Text>
      </View>

      <Text style={styles.heading}>Choose a scenario</Text>

      <FlatList
        data={city.scenarios}
        keyExtractor={(s) => s.id}
        renderItem={({ item }) => (
          <TouchableOpacity
            style={styles.card}
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
              navigation.navigate("Chat", { city, scenario: item });
            }}
          >
            <Text style={styles.scenarioEmoji}>{item.emoji}</Text>
            <View style={{ flex: 1 }}>
              <Text style={styles.scenarioName}>{item.name}</Text>
              <Text style={styles.scenarioSummary}>{item.summary}</Text>
            </View>
            <Text style={styles.go}>▶</Text>
          </TouchableOpacity>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg, padding: spacing.lg },
  header: { backgroundColor: colors.card, borderRadius: radius.lg, padding: spacing.lg, marginBottom: spacing.lg, alignItems: "center", borderWidth: 1 },
  emoji: { fontSize: 48, marginBottom: spacing.sm },
  tagline: { color: colors.textMuted, textAlign: "center", fontStyle: "italic" },
  heading: { color: colors.text, fontSize: 18, fontWeight: "700", marginBottom: spacing.md },
  card: { flexDirection: "row", alignItems: "center", backgroundColor: colors.card, padding: spacing.md, borderRadius: radius.md, marginBottom: spacing.sm },
  scenarioEmoji: { fontSize: 28, marginRight: spacing.md },
  scenarioName: { color: colors.text, fontSize: 16, fontWeight: "600" },
  scenarioSummary: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
  go: { color: colors.primary, fontSize: 16, marginLeft: spacing.sm }
});
`,

  "src/screens/ChatScreen.js": `import React, { useEffect, useRef, useState } from "react";
import { View, Text, StyleSheet, TextInput, TouchableOpacity, FlatList, KeyboardAvoidingView, Platform, ActivityIndicator, Alert } from "react-native";
import * as Speech from "expo-speech";
import * as Haptics from "expo-haptics";
import { sendMessage } from "../api";
import { saveLocalProgress } from "../storage";
import { colors, spacing, radius } from "../theme";
import FeedbackBar from "../components/FeedbackBar";
import MissionPill from "../components/MissionPill";

export default function ChatScreen({ route }) {
  const { city, scenario } = route.params;
  const [history, setHistory] = useState([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [missionStatus, setMissionStatus] = useState("in_progress");
  const [persona, setPersona] = useState(null);
  const listRef = useRef(null);

  useEffect(() => {
    const intro = { role: "assistant", content: \`¡Hola! Bienvenido a \${scenario.name}. ¿Cómo te puedo ayudar hoy?\` };
    setHistory([intro]);
  }, []);

  useEffect(() => {
    saveLocalProgress({ visitedCities: [city.id] });
  }, []);

  const speak = (text, voice) => {
    Speech.stop();
    Speech.speak(text, { language: voice || "es-ES", rate: 0.95, pitch: 1.0 });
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
      setFeedback(res.feedback);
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
      setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 100);
    }
  };

  const replayLast = () => {
    const last = [...history].reverse().find(m => m.role === "assistant");
    if (last) speak(last.content, persona?.voice);
  };

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === "ios" ? "padding" : undefined} keyboardVerticalOffset={90}>
      <View style={styles.topBar}>
        <View>
          <Text style={styles.personaName}>{persona?.name || "Loading..."}</Text>
          <Text style={styles.personaDialect}>{city.name} · {persona?.voice || ""}</Text>
        </View>
        <MissionPill status={missionStatus} />
      </View>

      <View style={styles.objectivesBox}>
        <Text style={styles.objectivesTitle}>🎯 Objectives</Text>
        {(scenario.objectives || ["Have a conversation"]).slice(0, 3).map((o, i) => (
          <Text key={i} style={styles.objective}>• {o}</Text>
        ))}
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
        <TouchableOpacity style={styles.iconBtn} onPress={replayLast}>
          <Text style={{ fontSize: 18 }}>🔁</Text>
        </TouchableOpacity>
        <TextInput
          style={styles.input}
          placeholder="Escribe en español..."
          placeholderTextColor={colors.textDim}
          value={input}
          onChangeText={setInput}
          onSubmitEditing={onSend}
          returnKeyType="send"
          editable={!busy}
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
  iconBtn: { padding: spacing.sm, backgroundColor: colors.card, borderRadius: radius.md },
  input: { flex: 1, backgroundColor: colors.card, color: colors.text, padding: spacing.md, borderRadius: radius.md, fontSize: 14 },
  sendBtn: { backgroundColor: colors.primary, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, borderRadius: radius.md },
  sendText: { color: "#0f172a", fontWeight: "700" }
});
`,

  "src/screens/ProgressScreen.js": `import React, { useEffect, useState } from "react";
import { View, Text, StyleSheet, ScrollView } from "react-native";
import { getLocalProgress } from "../storage";
import { colors, spacing, radius } from "../theme";

export default function ProgressScreen() {
  const [p, setP] = useState(null);
  useEffect(() => { getLocalProgress().then(setP); }, []);
  if (!p) return <View style={styles.container}><Text style={styles.text}>Loading...</Text></View>;

  return (
    <ScrollView style={styles.container} contentContainerStyle={{ padding: spacing.lg }}>
      <View style={styles.row}>
        <Stat label="XP" value={p.xp || 0} />
        <Stat label="Streak" value={(p.streak || 0) + "🔥"} />
        <Stat label="Cities" value={(p.visitedCities || []).length} />
      </View>

      <Text style={styles.section}>🏆 Mastered Slang</Text>
      <View style={styles.chipBox}>
        {(p.masteredPhrases || []).length === 0
          ? <Text style={styles.muted}>No phrases mastered yet. Start a conversation!</Text>
          : p.masteredPhrases.map((s, i) => (
              <View key={i} style={styles.chip}><Text style={styles.chipText}>{s}</Text></View>
            ))}
      </View>

      <Text style={styles.section}>🌎 Cities visited</Text>
      <Text style={styles.muted}>{(p.visitedCities || []).join(", ") || "None yet"}</Text>
    </ScrollView>
  );
}

function Stat({ label, value }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  row: { flexDirection: "row", justifyContent: "space-around", marginBottom: spacing.xl },
  stat: { alignItems: "center", backgroundColor: colors.card, padding: spacing.lg, borderRadius: radius.lg, flex: 1, marginHorizontal: 4 },
  statValue: { color: colors.text, fontSize: 24, fontWeight: "700" },
  statLabel: { color: colors.textMuted, fontSize: 12, marginTop: 4 },
  section: { color: colors.text, fontSize: 16, fontWeight: "700", marginTop: spacing.lg, marginBottom: spacing.sm },
  text: { color: colors.text, padding: spacing.lg },
  muted: { color: colors.textMuted, fontSize: 13 },
  chipBox: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  chip: { backgroundColor: colors.primaryDark + "55", paddingHorizontal: spacing.md, paddingVertical: spacing.xs, borderRadius: radius.xl, borderWidth: 1, borderColor: colors.primary },
  chipText: { color: colors.primary, fontSize: 12, fontWeight: "600" }
});
`,

  "src/components/FeedbackBar.js": `import React from "react";
import { View, Text, StyleSheet } from "react-native";
import { colors, spacing, radius } from "../theme";

export default function FeedbackBar({ feedback }) {
  if (!feedback) return null;
  const conf = feedback.confidence || 0;
  return (
    <View style={styles.box}>
      <View style={styles.row}>
        <Text style={styles.label}>Confidence</Text>
        <Text style={styles.value}>{conf}%</Text>
      </View>
      <View style={styles.barOuter}>
        <View style={[styles.barInner, { width: \`\${conf}%\`, backgroundColor: conf > 70 ? colors.success : conf > 40 ? colors.warning : colors.danger }]} />
      </View>
      {feedback.usedSlang?.length > 0 && (
        <View style={styles.slangRow}>
          {feedback.usedSlang.map((s, i) => (
            <View key={i} style={styles.slangChip}><Text style={styles.slangText}>{s}</Text></View>
          ))}
        </View>
      )}
      {feedback.suggestions?.[0] && <Text style={styles.tip}>💡 {feedback.suggestions[0]}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { padding: spacing.md, backgroundColor: colors.card, marginHorizontal: spacing.md, borderRadius: radius.md, marginBottom: spacing.sm },
  row: { flexDirection: "row", justifyContent: "space-between", marginBottom: 4 },
  label: { color: colors.textMuted, fontSize: 11 },
  value: { color: colors.text, fontSize: 11, fontWeight: "700" },
  barOuter: { height: 6, backgroundColor: colors.bg, borderRadius: 3, overflow: "hidden" },
  barInner: { height: "100%", borderRadius: 3 },
  slangRow: { flexDirection: "row", flexWrap: "wrap", marginTop: spacing.sm, gap: 4 },
  slangChip: { backgroundColor: colors.success + "33", paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10 },
  slangText: { color: colors.success, fontSize: 11, fontWeight: "600" },
  tip: { color: colors.textMuted, fontSize: 11, marginTop: spacing.sm, fontStyle: "italic" }
});
`,

  "src/components/MissionPill.js": `import React from "react";
import { View, Text, StyleSheet } from "react-native";
import { colors, radius } from "../theme";

export default function MissionPill({ status }) {
  const completed = status === "completed";
  return (
    <View style={[styles.pill, { backgroundColor: completed ? colors.success + "33" : colors.warning + "33", borderColor: completed ? colors.success : colors.warning }]}>
      <View style={[styles.dot, { backgroundColor: completed ? colors.success : colors.warning }]} />
      <Text style={[styles.text, { color: completed ? colors.success : colors.warning }]}>
        {completed ? "Complete 🎉" : "In progress"}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: { flexDirection: "row", alignItems: "center", paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.xl, borderWidth: 1 },
  dot: { width: 6, height: 6, borderRadius: 3, marginRight: 6 },
  text: { fontSize: 11, fontWeight: "700" }
});
`
};

// ─── WRITE EVERYTHING ───
function writeAll() {
  if (fs.existsSync(root)) {
    console.error(`❌ Folder "${root}" already exists. Delete or rename it first.`);
    process.exit(1);
  }
  fs.mkdirSync(root, { recursive: true });
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(root, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
    console.log("✓", rel);
  }
  console.log(`\n✅ Created ${Object.keys(files).length} files in ./mundolingo-mobile`);
  console.log("\nNext steps:");
  console.log("  cd mundolingo-mobile");
  console.log("  npm install");
  console.log("  cp .env.example .env   # optional: add OPENAI_API_KEY");
  console.log("  npm run dev            # starts backend + Expo together");
  console.log("\nThen scan the QR with Expo Go on your phone, or press i / a / w.");
}

writeAll();
