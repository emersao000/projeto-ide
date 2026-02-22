import { Router } from 'express';
import { reactTsTailwind } from '../templates/react-ts-tailwind';
import { vueTsTailwind } from '../templates/vue-ts-tailwind';
import { vanillaJs } from '../templates/vanilla-js';

const router = Router();

const TEMPLATES: Record<string, { name: string; description: string; getFiles: () => Record<string, string> }> = {
  'react-ts-tailwind': {
    name: 'React + TypeScript + Tailwind',
    description: 'Modern React app with TypeScript and Tailwind CSS',
    getFiles: reactTsTailwind,
  },
  'vue-ts-tailwind': {
    name: 'Vue 3 + TypeScript + Tailwind',
    description: 'Vue 3 app with TypeScript and Tailwind CSS',
    getFiles: vueTsTailwind,
  },
  'vanilla-js': {
    name: 'Vanilla JavaScript',
    description: 'Plain HTML, CSS, and JavaScript',
    getFiles: vanillaJs,
  },
};

// List all templates
router.get('/', (_req, res) => {
  const list = Object.entries(TEMPLATES).map(([id, t]) => ({
    id,
    name: t.name,
    description: t.description,
  }));
  res.json({ templates: list });
});

// Get template files
router.get('/:id/files', (req, res) => {
  const template = TEMPLATES[req.params.id];
  if (!template) {
    return res.status(404).json({ error: 'Template not found' });
  }
  res.json({ files: template.getFiles() });
});

export default router;
