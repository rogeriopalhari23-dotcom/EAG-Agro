-- Alcance da oposição declarada (revisão de 2026-10-27), sem reescrever as linhas existentes:
--  - covered_persons_json: hashes das pessoas identificadas como citadas nas páginas lidas (cláusula "pessoas citadas
--    no site"); quem não estiver na lista fica "alcance a confirmar", nunca oposição comprovada;
--  - condition_scope: this_sentence | context_uncertain (condição citada em outra frase do parágrafo) | none_found;
--  - context_conditions_json: condições citadas no mesmo parágrafo;
--  - reclass_note: a regra atual leria a frase de outra forma; a restrição gravada continua até revisão.
ALTER TABLE contact_objections ADD COLUMN covered_persons_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE contact_objections ADD COLUMN condition_scope TEXT;
ALTER TABLE contact_objections ADD COLUMN context_conditions_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE contact_objections ADD COLUMN reclass_note TEXT;
