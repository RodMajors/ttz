-- DB2 exports do not distinguish player spells from other spell records.
-- The importer stores those rows as UNCLASSIFIED instead of guessing PLAYER.
ALTER TABLE `game_spells` DROP CHECK `chk_game_spell_source_type`;

ALTER TABLE `game_spells`
    ADD CONSTRAINT `chk_game_spell_source_type`
        CHECK (`source_type` IN ('ENCOUNTER', 'PLAYER', 'UNCLASSIFIED'));
