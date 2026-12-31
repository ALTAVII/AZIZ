// ============================================================
// commands.js — Commandes du bot données à la voix (« Aziz, rends Thomas muet »)
//
// Ce sont les commandes slash elles-mêmes, avec la même vérification des droits (canUse).
// L'ordre doit se trouver dans la voix de la personne qui a dit « Aziz » : on ne devine
// jamais qui parle, sinon n'importe qui pourrait profiter des droits d'un admin.
//
// Volontairement absentes : /ban, /unban et /clear (trop graves pour un mot mal compris),
// et celles qui demandent un fichier, un salon ou un formulaire.
// ============================================================

const { PermissionFlagsBits } = require('discord.js');
const { NEVER_DISCONNECT_IDS } = require('../../config');
const { createLogger } = require('../../logger');
const { canUse } = require('../../utils/permissions');

const log = createLogger('commande vocale');

const CONFIRM_MS = 30_000;
const CONFIRM_WORDS = /confirm|\boui\b|vas[- ]?y|\bok\b|d'accord|c'est bon/;
const MAX_TEXT = 200;
const WEEK_MINUTES = 7 * 24 * 60;

/** Sortir quelqu'un du vocal : n'existe pas en commande slash. */
const disconnect = {
  access: { mod: PermissionFlagsBits.MoveMembers },
  async execute(interaction) {
    const member = await interaction.guild.members.fetch(interaction.options.getUser('utilisateur').id);
    if (!member.voice.channelId) return interaction.reply({ content: "❌ Cette personne n'est pas en vocal." });
    try {
      await member.voice.disconnect(`Demandé à la voix par ${interaction.user.tag}`);
      await interaction.reply({ content: '✅ Cette personne a été déconnectée du vocal.' });
    } catch (err) {
      log.warn(`Déconnexion impossible : ${err.message}`);
      await interaction.reply({ content: "❌ Je n'ai pas la permission de déconnecter cette personne." });
    }
  },
};

/**
 * `words` : ce que la personne doit avoir dit (sans accents) ; `target` : où chercher la personne visée ;
 * `removes` : la personne visée se retrouve hors du vocal ;
 * `minutes` / `text` : option de la commande slash à remplir.
 */
const VOICE_COMMANDS = {
  rappel: { help: 'rappeler quelque chose à la personne qui parle (minutes, texte)', minutes: 'temps', text: 'raison' },
  info: { help: "afficher les informations d'un membre dans le salon écrit (utilisateur)", target: 'server' },
  avatar: { help: "afficher la photo de profil d'un membre dans le salon écrit (utilisateur)", target: 'server' },
  jouer: { help: 'indiquer que la personne qui parle joue à un jeu (jeu)' },
  stop: { help: 'indiquer que la personne qui parle a fini de jouer. Ne sert pas à te faire taire' },
  musique: {
    help: "rendre quelqu'un muet pendant 1 minute (utilisateur)",
    target: 'voice',
    words: /mut|muet|micro|tais|taire|musique|parl|coupe/,
  },
  son: {
    help: "rendre quelqu'un sourd pendant 1 minute (utilisateur)",
    target: 'voice',
    words: /sourd|\bson\b|casque|enten|deaf/,
  },
  deconnecter: {
    command: disconnect,
    removes: true,
    help: "sortir quelqu'un du salon vocal, il reste sur le serveur (utilisateur). C'est le choix par défaut pour « vire-le »",
    target: 'voice',
    words: /deco|vocal|vir|eject|degag|sor[st]|kick|expuls|dehors/,
  },
  timeout: {
    help: "exclure temporairement quelqu'un (utilisateur, minutes, texte : la raison si on la donne)",
    target: 'voice',
    minutes: 'duree',
    removes: true, // Discord sort du vocal une personne exclue
    text: 'raison',
    textOptional: true,
    words: /time|exclu|isol|puni|bloqu|sanction/,
  },
  untimeout: {
    help: "retirer l'exclusion temporaire de quelqu'un (utilisateur)",
    target: 'server',
    words: /time|exclu|retir|enlev|lev|debloqu|pardon/,
  },
  warn: {
    help: 'envoyer un avertissement en privé (utilisateur, texte : la raison)',
    target: 'voice',
    text: 'raison',
    words: /warn|avert/,
  },
  kick: {
    help: "expulser quelqu'un DU SERVEUR (utilisateur), seulement si on dit « kick » ou « du serveur »",
    target: 'voice',
    text: 'raison',
    textOptional: true,
    confirm: true,
    removes: true,
    words: /kick|serveur/,
  },
};

const COMMAND_TOOL = {
  name: 'executer_commande',
  description:
    "Exécute une commande du bot, seulement quand quelqu'un te l'ordonne en t'appelant. Le bot vérifie lui-même si la " +
    `personne a le droit. Commandes : ${Object.entries(VOICE_COMMANDS)
      .map(([name, { help }]) => `« ${name} » pour ${help}`)
      .join(' ; ')}.`,
  behavior: 'BLOCKING',
  parameters: {
    type: 'OBJECT',
    properties: {
      commande: { type: 'STRING', enum: Object.keys(VOICE_COMMANDS) },
      utilisateur: { type: 'STRING', description: 'Pseudo de la personne visée' },
      minutes: { type: 'INTEGER', description: 'Durée en minutes' },
      texte: { type: 'STRING', description: 'Raison, ou chose à rappeler' },
      jeu: { type: 'STRING', enum: ['valorant', 'lol'] },
    },
    required: ['commande'],
  },
};

const CONFIRM_TOOL = {
  name: 'confirmer_commande',
  description: "Exécute la commande en attente, quand la personne qui l'a demandée vient de la confirmer.",
  behavior: 'BLOCKING',
};

/** Texte sans accents, majuscules ni lettres stylisées, pour comparer. */
const simplify = (text) => text.normalize('NFKD').replace(/\p{M}/gu, '').replace(/’/g, "'").toLowerCase();
const letters = (text) => simplify(text).replace(/[^\p{L}\p{N}]/gu, '');

/** Nombre de lettres à changer pour passer de a à b. */
function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return row[b.length];
}

/**
 * Personnes dont le pseudo correspond à ce qui a été entendu. Plusieurs résultats : on ne choisit pas.
 * @param {string} spoken
 * @param {import('discord.js').GuildMember[]} members
 */
function matchMembers(spoken, members) {
  const wanted = letters(spoken);
  if (wanted.length < 2) return [];
  const named = members.map((member) => ({
    member,
    names: [member.displayName, member.user.username].filter(Boolean).map(letters).filter(Boolean),
  }));
  const tests = [
    (name) => name === wanted,
    (name) => wanted.length >= 3 && name.length >= 3 && (name.includes(wanted) || wanted.includes(name)),
    (name) => distance(name, wanted) <= Math.floor(Math.max(name.length, wanted.length) / 4),
  ];
  for (const test of tests) {
    const found = named.filter(({ names }) => names.some(test)).map(({ member }) => member);
    if (found.length > 0) return found;
  }
  return [];
}

class VoiceCommands {
  /**
   * @param {object} options
   * @param {import('discord.js').Guild} options.guild
   * @param {() => import('discord.js').GuildMember[]} options.present Membres du salon vocal, sans les bots
   * @param {import('discord.js').TextBasedChannel} options.textChannel Où écrire les réponses à afficher
   * @param {(words?: RegExp) => Promise<{ userId: string, phrase: number } | null>} options.findCaller
   *   Personne qui a dit « Aziz », et dont la voix contient ces mots
   */
  constructor({ guild, present, textChannel, findCaller }) {
    Object.assign(this, { guild, present, textChannel, findCaller });
    /** @type {{ userId: string, phrase: number, args: object, target: object, until: number } | null} */
    this.pending = null;
    /** Dernier ordre exécuté : Gemini appelle parfois deux fois pour la même phrase */
    this.done = new Set();
    this.donePhrase = null;
  }

  /**
   * @param {{ name: string, args?: object }} call
   * @returns {Promise<{ response: object, note: string }>}
   */
  async handle({ name, args = {} }) {
    try {
      return name === CONFIRM_TOOL.name ? await this.#confirm() : await this.#order(args);
    } catch (err) {
      log.error('Erreur :', err);
      return { response: { erreur: 'La commande a planté.' }, note: `❌ commande en erreur : ${err.message}` };
    }
  }

  async #order(args) {
    const spec = Object.hasOwn(VOICE_COMMANDS, args.commande ?? '') ? VOICE_COMMANDS[args.commande] : null;
    if (!spec) return this.#fail('Cette commande ne se donne pas à la voix.', args.commande);

    const caller = await this.findCaller(spec.words);
    if (!caller)
      return this.#fail("Je n'ai pas bien entendu qui le demande. Il faut répéter la phrase entière.", args.commande);
    const denied = await this.#denied(caller.userId, args.commande, spec);
    if (denied) return denied;

    let target = null;
    if (spec.target) {
      const present = this.present();
      let found = matchMembers(args.utilisateur ?? '', present);
      if (found.length === 0 && spec.target === 'server') {
        const everyone = [...this.guild.members.cache.values()].filter((member) => !member.user.bot);
        found = matchMembers(args.utilisateur ?? '', everyone);
      }
      if (found.length !== 1) {
        const names = present.map((member) => member.displayName).join(', ');
        const reason = found.length > 1 ? 'Plusieurs personnes correspondent' : 'Personne ne correspond';
        return this.#fail(`${reason} à « ${args.utilisateur ?? '?'} ». Dans le salon : ${names}.`, args.commande);
      }
      [target] = found;
      if (spec.removes && NEVER_DISCONNECT_IDS.includes(target.id)) {
        return {
          response: {
            refus: `${target.displayName} est intouchable : tu ne le fais jamais sortir du vocal. Refuse, avec humour.`,
          },
          note: `🛡️ ${args.commande} refusé : ${target.displayName} est protégé`,
        };
      }
    }
    if (spec.minutes && !(Number.isInteger(args.minutes) && args.minutes >= 1 && args.minutes <= WEEK_MINUTES)) {
      return this.#fail('Il faut une durée, entre 1 minute et 7 jours.', args.commande);
    }
    if (spec.text && !spec.textOptional && !args.texte?.trim()) {
      return this.#fail('Il manque la raison, ou la chose à rappeler.', args.commande);
    }

    if (this.donePhrase !== caller.phrase) this.done.clear();
    this.donePhrase = caller.phrase;
    const key = `${args.commande} ${target?.id}`;
    if (this.done.has(key)) return { response: { resultat: 'Déjà fait.' }, note: `⚙️ ${args.commande} : déjà fait` };
    this.done.add(key);

    if (spec.confirm) {
      this.pending = { ...caller, args, target, until: Date.now() + CONFIRM_MS };
      return {
        response: {
          consigne: `Demande confirmation : « ${args.commande} » sur ${target.displayName}. Il faut répondre « Aziz, je confirme ».`,
        },
        note: `⏳ ${args.commande} ${target.displayName} : attend la confirmation`,
      };
    }
    return this.#run(caller.userId, args, target);
  }

  async #confirm() {
    const { pending } = this;
    if (!pending || Date.now() > pending.until) return this.#fail("Il n'y a rien à confirmer.", 'confirmation');
    const caller = await this.findCaller(CONFIRM_WORDS);
    // La même personne, dans une nouvelle phrase
    if (caller?.userId !== pending.userId || caller.phrase === pending.phrase || this.pending !== pending) {
      return this.#fail("Seule la personne qui l'a demandé peut confirmer.", 'confirmation');
    }
    this.pending = null;
    const { commande } = pending.args;
    return (
      (await this.#denied(pending.userId, commande, VOICE_COMMANDS[commande])) ??
      this.#run(pending.userId, pending.args, pending.target)
    );
  }

  #commandOf(name, spec) {
    return spec.command ?? this.guild.client.commands.get(name);
  }

  /** Mêmes droits que la commande slash, avec les rôles du moment. */
  async #denied(userId, name, spec) {
    const member = await this.guild.members.fetch({ user: userId, force: true });
    if (canUse({ member, guildId: this.guild.id }, this.#commandOf(name, spec).access)) return null;
    return {
      response: { refus: `${member.displayName} n'a pas le rôle ou la permission pour ça. Refuse, avec humour.` },
      note: `⛔ ${name} refusé à ${member.displayName} : pas la permission`,
    };
  }

  #fail(reason, name) {
    return { response: { erreur: reason }, note: `❌ ${name ?? 'commande'} : ${reason}` };
  }

  async #run(userId, args, target) {
    const spec = VOICE_COMMANDS[args.commande];
    const command = this.#commandOf(args.commande, spec);
    const member = await this.guild.members.fetch(userId);
    // Pas de @everyone glissé dans une raison
    const text = args.texte?.replace(/@/g, '').trim().slice(0, MAX_TEXT) || null;
    const said = [];
    const answer = async (payload) => {
      const { content, embeds } = typeof payload === 'string' ? { content: payload } : payload;
      if (content) said.push(content);
      if (embeds?.length > 0) {
        await this.textChannel.send({ embeds, allowedMentions: { parse: [] } });
        said.push('Affiché dans le salon écrit.');
      }
    };
    /** Ce que les commandes slash utilisent d'une interaction */
    const interaction = {
      guild: this.guild,
      guildId: this.guild.id,
      client: this.guild.client,
      channel: this.textChannel,
      member,
      user: member.user,
      options: {
        getUser: () => target?.user ?? null,
        getInteger: (option) => (option === spec.minutes ? args.minutes : null),
        getString: (option) => (option === spec.text ? text : null),
      },
      deferReply: async () => {},
      reply: answer,
      editReply: answer,
      followUp: answer,
      update: answer,
    };

    if (args.commande === 'jouer') {
      if (!['valorant', 'lol'].includes(args.jeu)) return this.#fail('Il faut choisir Valorant ou LoL.', 'jouer');
      await command.buttons.playgame(interaction, args.jeu);
    } else {
      await command.execute(interaction);
    }

    const result = said.join(' ').replace(/\*\*/g, '').replace(/\s+/g, ' ') || 'Fait.';
    const who = `${member.displayName} : ${args.commande}${target ? ` ${target.displayName}` : ''}`;
    log.info(`${member.user.tag} → ${args.commande}${target ? ` ${target.user.tag}` : ''}`);
    return { response: { resultat: result }, note: `⚙️ ${who} → ${result}` };
  }
}

module.exports = { VoiceCommands, COMMAND_TOOL, CONFIRM_TOOL, VOICE_COMMANDS, matchMembers, simplify };
