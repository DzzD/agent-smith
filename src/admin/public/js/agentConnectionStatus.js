export function updateAgentConnectionIcon(icon, connected)
{
  const label = connected ? 'Connected' : 'Disconnected';
  icon.classList.add('agent-connection-icon');
  icon.dataset.connected = String(connected);
  icon.setAttribute('role', 'img');
  icon.setAttribute('aria-label', label);
  icon.title = label;
  return label;
}
