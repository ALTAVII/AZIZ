const { SlashCommandBuilder } = require('discord.js');

// /ipl — Explique ce qu'est un IPL dans GTA V / RAGE MP
module.exports = {
  data: new SlashCommandBuilder().setName('ipl').setDescription("Explique ce qu'est un IPL dans GTA V / RAGE MP"),

  async execute(interaction) {
    await interaction.reply({
      content: `Un IPL (Interior Placement Loader) est un fichier interne à GTA V qui dit au jeu "charge cet intérieur en mémoire".

Par défaut, GTA V ne charge pas tous les intérieurs en même temps pour économiser les ressources. Les appartements, bunkers, bureaux, etc. sont invisibles et inaccessibles jusqu'à ce que le jeu reçoive l'instruction de les charger.

En appelant un IPL dans ton code RAGE MP, tu "actives" l'intérieur : il apparaît dans le monde et les joueurs peuvent y entrer. Sans ça, le lieu n'existe tout simplement pas dans la session.
https://wiki.rage.mp/wiki/Interiors_and_Locations`,
    });
  },
};
