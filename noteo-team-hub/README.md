# Noteo Team Hub

Interface de gestion de l'équipe Noteo avec 21 agents IA connectés à l'API Claude.

## Déploiement sur Vercel

1. Pousse ce dossier sur ton repo GitHub `project-noteo`
2. Va sur [vercel.com](https://vercel.com) et importe le projet
3. Dans les paramètres du projet Vercel, ajoute la variable d'environnement :
   - **Nom** : `ANTHROPIC_API_KEY`
   - **Valeur** : ta clé API Anthropic
4. Déploie !

## Structure

```
noteo-team-hub/
├── api/
│   └── chat.js          # Serverless function (proxy API Claude)
├── public/
│   └── index.html       # Hub interface
├── .claude/
│   └── agents/          # 21 fichiers d'agents pour Claude Code
├── vercel.json          # Config Vercel
└── package.json
```

## Agents (21)

| Département | Agents |
|-------------|--------|
| Direction | Laïla (Coordinatrice), Adam (Produit) |
| Core Dev | Arjun (Electron), Megan (React), Kevin (DevOps) |
| Audio & MIDI | Tyler (Audio), Daniel (Son) |
| 3D & Vision | Jessica (3D), Tom (Animation), Nina (Vision), Mark (Biomécanique) |
| Musique | Emily (Piano), Victor (Théorie), Chloé (Partitions) |
| Contenu | Sophie (Pédagogie), Zoé (Gamification), Ethan (Vidéo), Carmen (Traduction) |
| QA & Design | Lauren (UI/UX), Jake (QA), Sam (Cybersécurité) |
