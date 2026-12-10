module.exports = function errorHandler(error, _req, res, _next) {
  if (error.type === 'entity.parse.failed') return res.status(400).json({ message: 'El cuerpo JSON no es válido.' });
  if (error.type === 'entity.too.large') return res.status(413).json({ message: 'El formulario excede el tamaño permitido.' });
  if ([2601, 2627].includes(error.number)) return res.status(409).json({ message: 'Ya existe un registro con ese código, secuencia o relación.' });
  if (error.number === 547) return res.status(422).json({ message: 'Revisa las referencias y los valores permitidos del registro.' });
  if ([401, 403, 404, 409, 422, 429].includes(error.status)) return res.status(error.status).json({ message: error.message });
  res.status(503).json({ message: 'El servicio de datos no está disponible. Revisa la configuración del backend y SQL Server.' });
};
