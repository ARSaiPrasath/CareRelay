# CareRelay — Gate 0 Voice Test Sheet & 3-Minute YouTube Storyboard

> **Hackathon:** India Runs on Voice (Scaler × Wispr Flow) — Healthcare Track  
> **Format:** Unlisted/Public YouTube video (max **3:00**) + Public GitHub repo with `docker-compose.yml` + PDF Pitch Deck  
> **Primary Demo Language:** **Tamil + English** (with burned-in English subtitles for non-Tamil judges)

---

## Part 1: Gate 0 — No-Wispr-Key Voice Feasibility Test (15 Minutes)

Run these **6 exact spoken test cases** on **both** candidates before finalizing which STT path leads the YouTube demo:
* **Candidate A (Primary Target):** Chrome / Edge Web Speech API (`ta-IN`) on `http://localhost:3000`
* **Candidate B (Backup / Accuracy Upgrade):** Installed **Wispr Flow Pro** app (Tamil enabled in Flow languages + CareRelay Medical Dictionary CSV imported)

### Test Phrases & Logging Table

| # | Scenario | Spoken Tamil / Tanglish Phrase | English Meaning | Chrome `ta-IN` Transcript & Latency | Installed Flow Pro Transcript & Latency | Pass? |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | **Night schedule query** | *"ராத்திரி சாப்பிட்ட அப்புறம் எந்த மாத்திரை போடணும்?"* | "Which tablet should I take after dinner tonight?" | *(record here)* | *(record here)* | ☐ |
| 2 | **Tanglish medicine + dose** | *"Amoxicillin 500 mg காலை இரவு சாப்பிட்ட அப்புறம்"* | "Amoxicillin 500 mg morning and night after food" | *(record here)* | *(record here)* | ☐ |
| 3 | **Teach-back (intentional error)** | *"Amoxicillin 500 mg சாப்பிடுவதற்கு முன்"* | "Amoxicillin 500 mg before food" | *(record here)* | *(record here)* | ☐ |
| 4 | **Positive warning sign** | *"எனக்கு இப்போ ரொம்ப தலை சுத்துது"* | "I feel very dizzy right now" | *(record here)* | *(record here)* | ☐ |
| 5 | **Negated warning sign** | *"எனக்கு தலை சுத்தல, நல்லா இருக்கேன்"* | "I am not dizzy, I feel fine" | *(record here)* | *(record here)* | ☐ |
| 6 | **Mic silence / denied** | *(Stay silent OR deny mic permission)* | Verify spoken Tamil recovery prompt + visual retry / backup | *(record here)* | *(record here)* | ☐ |

### Gate 0 Decision Rule
* **If Chrome `ta-IN` gets >= 4/5 clean transcripts (especially #1, #3, #4, #5):** Keep **Browser Web Speech (`ta-IN`) as Primary** (true 1-tap zero-reading patient loop + zero-secret judge startup) and **Installed Wispr Flow Pro as Backup** + Caregiver/Dictionary showcase.
* **If Chrome `ta-IN` misses key Tamil/Tanglish phrases:** Use **Installed Wispr Flow Pro** for the recorded patient dictation (transparently showing Flow activation) while keeping Browser STT as the zero-setup judge fallback.

---

## Part 2: 3-Minute YouTube Video Storyboard (Split-Screen Friendly)

**Visual Setup:** Left half of screen = **Lakshmi Amma (Patient, Mobile Viewport, Tamil)**. Right half = **Karthik (Urban Caregiver in Bengaluru, Desktop View, English)**. Burn **English subtitles** at the bottom whenever Tamil is spoken.

### Scene 1 — The Problem (`0:00 – 0:25`)
* **Visual:** Flash a real-looking English hospital discharge paper with dense medical jargon -> transition to split-screen CareRelay.
* **Voiceover (English):** *"Millions of elderly patients in India go home with English discharge papers they can't read. CareRelay turns a clinician-verified discharge plan into a voice-first companion in their mother tongue—while keeping their urban family in the loop."*
* **Subtitle / Overlay:** `Zero unverified AI advice · Strictly grounded in the approved care plan`

### Scene 2 — Zero-Reading 1-Tap Tamil Voice Q&A (`0:25 – 1:10`)
* **Visual:** Focus on Lakshmi Amma's simplified Tamil screen (big VoiceOrb + ☀️/🌙 pictorial medicine cards).
* **Action:** Tap VoiceOrb -> speak Tamil: *"ராத்திரி சாப்பிட்ட அப்புறம் எந்த மாத்திரை போடணும்?"*
  * **Subtitle:** `"Which tablet should I take after dinner tonight?"`
  * **App Response:** Speaks read-back confirmation (*"நான் கேட்டது..."*) -> tap ✅ (or say *"சரி"*) -> CareRelay speaks the approved Tamil Amoxicillin instruction and shows the morning, night and meal cues. **Explain simpler** reads the schedule cues before the full instruction.

### Scene 3 — Empathetic Tamil Teach-Back (`1:10 – 1:55`)
* **Visual:** Tap **🩺 புரிந்ததை சரிபார்க்க (Check my understanding)**.
* **Action (Wrong Attempt):** Amma says: *"Amoxicillin 500 mg சாப்பிடுவதற்கு முன்"* (`"Amoxicillin 500 mg before food"`).
* **App Response:** CareRelay catches the **before-food vs. after-food** mismatch and gently explains in Tamil to take it **after food**.
* **Action (Retry):** Amma says *"அமோக்சிசிலின் 500 மில்லிகிராம் ஒரு மாத்திரை காலை இரவு சாப்பிட்ட பிறகு"* (`"One Amoxicillin 500 mg tablet, morning and night after food"`) and confirms the read-back. CareRelay marks the instruction recalled.
* **Split-Screen Beat:** Switch to Karthik's Caregiver dashboard in the same demo session and show Amma's updated **Care Check** status.

### Scene 4 — Red-Flag Symptom Check-In -> Caregiver Alert (`1:55 – 2:35`)
* **Visual:** Tap **🚨 உடல்நிலை சரியில்லை (I'm not feeling well)**.
* **Action:** Amma speaks: *"எனக்கு இப்போ ரொம்ப தலை சுத்துது"* (`"I feel very dizzy right now"`).
* **App Response:**
  * **Left (Patient):** Immediate full-focus red-flag **Emergency Alert** with spoken Tamil urgent guidance (*"உடனடியாக அவசர உதவி பெறுங்கள்"*).
  * **Right (Caregiver):** Prominent **Urgent Warning Banner** appears at the top of Karthik's screen showing what Amma reported (clearly labeled as an in-app alert, not automatic emergency dispatch).

### Scene 5 — Architecture, Wispr Flow & Zero-Secret Startup (`2:35 – 3:00`)
* **Visual:** Quick cut showing `docker compose up` booting cleanly with **zero API keys**, plus CareRelay's **Wispr Companion Medical Dictionary** & Flow Pro compatibility.
* **Voiceover (English):** *"CareRelay isn't a generic medical chatbot—every answer is constrained to a verified care plan, works for non-literate rural elders and urban families alike, supports Wispr Flow with a custom medical dictionary, and runs out of the box with `docker compose up`."*
