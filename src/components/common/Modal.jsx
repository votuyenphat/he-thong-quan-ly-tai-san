// src/components/common/Modal.jsx
import React, { useEffect, useRef, useState, useCallback } from 'react';
import { X } from 'lucide-react';

const EXIT_DURATION_MS = 185;

export default function Modal({ isOpen, onClose, title, children, footer, size = 'default' }) {
  const [shouldRender, setShouldRender] = useState(Boolean(isOpen));
  const [isClosing, setIsClosing] = useState(false);
  const closedViaTriggerRef = useRef(false);
  const closeTimerRef = useRef(null);

  useEffect(() => {
    if (isOpen) {
      if (closeTimerRef.current) {
        clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      closedViaTriggerRef.current = false;
      setShouldRender(true);
      setIsClosing(false);
    } else if (shouldRender) {
      if (closedViaTriggerRef.current) {
        closedViaTriggerRef.current = false;
        setShouldRender(false);
        setIsClosing(false);
      } else {
        setIsClosing(true);
        closeTimerRef.current = setTimeout(() => {
          setShouldRender(false);
          setIsClosing(false);
          closeTimerRef.current = null;
        }, EXIT_DURATION_MS);
      }
    }

    return () => {
      if (closeTimerRef.current) {
        clearTimeout(closeTimerRef.current);
      }
    };
  }, [isOpen, shouldRender]);

  const handleRequestClose = useCallback(() => {
    if (isClosing) return;
    setIsClosing(true);
    closedViaTriggerRef.current = true;
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    closeTimerRef.current = setTimeout(() => {
      closeTimerRef.current = null;
      if (onClose) onClose();
    }, EXIT_DURATION_MS);
  }, [isClosing, onClose]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && isOpen && !isClosing) {
        handleRequestClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isClosing, handleRequestClose]);

  if (!shouldRender) return null;

  return (
    <div
      className={`modal-overlay ${isClosing ? 'closing' : ''}`}
      onClick={handleRequestClose}
    >
      <div
        className={`modal-content ${size === 'lg' ? 'modal-lg' : ''} ${isClosing ? 'closing' : ''}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h3 className="modal-title">{title}</h3>
          <button className="btn-icon" onClick={handleRequestClose} title="Đóng cửa sổ">
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">
          {children}
        </div>
        {footer && (
          <div className="modal-footer">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
